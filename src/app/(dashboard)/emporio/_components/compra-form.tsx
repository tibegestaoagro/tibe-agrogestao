"use client";

import { useMemo, useRef, useState } from "react";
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
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPost } from "@/lib/client-api";
import { CamposDePagamento, centavos, hoje, paraIso, usePagamentoDaCompra } from "./compra-pagamento";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import type { FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "./formato";
import { EscolherFornecedor } from "./escolher-fornecedor";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";

/**
 * "Compra sem nota" (Q38, Q61 a Q63, Q70, Q653).
 *
 * A `operation_key` só troca depois de uma compra gravada: reenviar após falha de rede não duplica.
 */

export type ProdutoParaCompra = {
  id: string;
  name: string;
  base_unit: string;
  apresentacoes: { id: string; name: string }[];
  /** Saldo e custo médio de hoje por loja, por unidade-base (Q296). */
  saldos_por_loja: Record<string, { stock_balance: number; average_cost: number | null }>;
};

type ItemLinha = { key: number; produto: string; apresentacao: string; qtd: string; total: string };

// Ordem visual, de cima para baixo.
const ORDEM = [
  "establishment_id",
  "supplier_id",
  "purchased_at",
  "items",
  "freight",
  "payment",
  "due_date",
  "down_payment",
  "installments",
  "paid_from",
  "cash_register_id",
] as const;
type Campo = (typeof ORDEM)[number];

const BASE = "__base__";

const TEXTOS_DO_PRODUTO = {
  vazio: "Produto",
  busca: "Pesquisar produto",
  dica: "Nome",
  lista: "Produtos",
  semResultado: "Nada com esse nome.",
};

export function CompraForm({
  lojas,
  produtos,
  abrirAoEntrar = false,
  lojaInicial = "",
  podePagarNoAto = true,
  podeCuidarDasNotas,
}: {
  podePagarNoAto?: boolean;
  /** Muda a linha de apoio: só quem tem `notas` vê "Lançar nota impressa" (Q654). */
  podeCuidarDasNotas: boolean;
  lojas: { id: string; name: string }[];
  produtos: ProdutoParaCompra[];
  /** A loja do topo: abre marcada se estiver entre as que podem lançar. */
  lojaInicial?: string;
  /** O atalho "Compra sem nota" do Início chega por `?nova=1` com o painel já aberto. */
  abrirAoEntrar?: boolean;
}) {
  const router = useRouter();
  const opcoesDeProduto = useMemo(() => produtos.map((p) => ({ id: p.id, rotulo: p.name })), [produtos]);
  const err = useErrosDeFormulario(ORDEM, "compra");
  const [open, setOpen] = useState(abrirAoEntrar);
  const [loading, setLoading] = useState(false);
  const chave = useRef<string | null>(null);
  const contador = useRef(1);
  const proximo = () => {
    contador.current += 1;
    return contador.current;
  };

  const novoItem = (): ItemLinha => ({ key: proximo(), produto: "", apresentacao: BASE, qtd: "", total: "" });
  const lojaDeAbertura = () =>
    lojaInicial && lojas.some((l) => l.id === lojaInicial) ? lojaInicial : lojas.length === 1 ? lojas[0].id : "";
  const [loja, setLoja] = useState(lojaDeAbertura);
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const [data, setData] = useState(hoje);
  const [recebida, setRecebida] = useState(true);
  const [itens, setItens] = useState<ItemLinha[]>(() => [{ key: 1, produto: "", apresentacao: BASE, qtd: "", total: "" }]);
  const [frete, setFrete] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<(SaldoNegativo & { assinatura: string }) | null>(null);

  function reiniciar() {
    setLoja(lojaDeAbertura());
    setFornecedor(null);
    setData(hoje());
    setRecebida(true);
    setItens([novoItem()]);
    setFrete("");
    pg.reiniciar();
    setSaldoNegativo(null);
    err.limparTudo();
  }

  // Totais em centavos, para o "falta fechar" não herdar erro de ponto flutuante.
  const totalItens = itens.reduce((s, i) => {
    const v = lerNumeroBr(i.total);
    return s + (v === null || v < 0 ? 0 : centavos(v));
  }, 0);
  const valorFrete = lerNumeroBr(frete);
  const totalFrete = valorFrete === null || valorFrete < 0 ? 0 : centavos(valorFrete);
  const total = totalItens + totalFrete;
  // Compra de propriedade do dono: entra só o custo, sem forma de pagamento nem conta a pagar.
  const deProps = fornecedor?.kind === "propriedade";
  const pg = usePagamentoDaCompra({ aberto: open, loja, total, semPagamento: deProps, semPagarNoAto: !podePagarNoAto, err });

  function atualizarItem(key: number, parte: Partial<ItemLinha>) {
    setItens((lista) => lista.map((i) => (i.key === key ? { ...i, ...parte } : i)));
    err.limparCampo("items");
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!loja) novos.establishment_id = "Escolha a loja que comprou.";
    if (!data) novos.purchased_at = "Informe a data da compra.";

    const itensApi: { emporio_product_id: string; presentation_id: string | null; quantity: number; item_total: number }[] = [];
    for (const i of itens) {
      const q = lerNumeroBr(i.qtd);
      const t = lerNumeroBr(i.total);
      if (!i.produto || q === null || q <= 0 || t === null || t < 0) {
        novos.items = "Cada item precisa de produto, quantidade maior que zero e valor.";
        break;
      }
      itensApi.push({
        emporio_product_id: i.produto,
        presentation_id: i.apresentacao === BASE ? null : i.apresentacao,
        quantity: q,
        item_total: t,
      });
    }

    if (frete.trim() !== "" && (valorFrete === null || valorFrete < 0)) {
      novos.freight = "Não consegui ler esse valor.";
    }

    pg.validar(novos, !!novos.items || !!novos.freight);

    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const corpo = {
      operation_key: (chave.current ??= crypto.randomUUID()),
      establishment_id: loja,
      supplier_id: fornecedor?.id ?? null,
      purchased_at: paraIso(data),
      received: recebida,
      freight: valorFrete,
      items: itensApi,
      ...(deProps ? {} : { payment: pg.corpo() }),
    };
    // A confirmação vale só para este mesmo corpo: mudou o valor, a conta ou a loja, o aviso volta a ser pedido.
    const assinatura = JSON.stringify(corpo);
    const confirmou = saldoNegativo !== null && saldoNegativo.assinatura === assinatura;
    const res = await apiPost("/api/v1/emporio/purchases", { ...corpo, ...(confirmou ? { confirmar_saldo_negativo: true } : {}) });
    setLoading(false);
    if (!res.ok) {
      const saldoDaConta = lerSaldoNegativo(res);
      if (saldoDaConta) {
        // Nada foi gravado: o aviso pede a confirmação e o mesmo botão reenvia com ela.
        setSaldoNegativo({ ...saldoDaConta, assinatura });
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    setSaldoNegativo(null);
    chave.current = null;
    setOpen(false);
    reiniciar();
    router.refresh();
  }

  // Q658: a recusa de `items` leva o foco ao produto do primeiro item sem produto.
  const semProduto = itens.find((i) => !i.produto);
  const alvoDaRecusa = err.focarCampoId === err.idDe("items") && semProduto ? `compra-item-${semProduto.key}-produto` : err.focarCampoId;
  // Congelado por tentativa: o alvo recalculado ao escolher o produto faria o `FormSheet` roubar o foco.
  const [foco, setFoco] = useState({ tentativa: err.tentativa, alvo: alvoDaRecusa });
  if (foco.tentativa !== err.tentativa) setFoco({ tentativa: err.tentativa, alvo: alvoDaRecusa });
  const focoDoPainel = foco.alvo;

  return (
    <FormSheet
      trigger={<Button>Compra sem nota</Button>}
      title="Compra sem nota"
      description="Para a compra que não tem nota fiscal. A mercadoria entra no estoque quando a compra é recebida."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        // Depois de uma falha o rascunho fica, para a pessoa corrigir e reenviar com a mesma chave.
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Registrar compra"}
      pending={loading}
      error={err.global}
      focarCampoId={focoDoPainel}
      tentativa={err.tentativa}
    >
      <p data-apoio-da-nota="" className="text-sm text-texto-secundario">
        {podeCuidarDasNotas
          ? "Tem nota com chave de 44 números? Feche este painel e use Bipar nota ou Lançar nota impressa. Talão sem chave se lança aqui. Nota de serviço entra em Notas recebidas, por Importar XML ou Bipar nota."
          : "Tem nota com chave de 44 números? Feche este painel e use Bipar nota; se ela ainda não chegou ao Tibé, peça ao escritório para lançá-la. Talão sem chave se lança aqui."}
      </p>
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} />}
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

      <Field label="Fornecedor" id={err.idDe("supplier_id")} error={err.erros.supplier_id} hint="Opcional.">
        {(campo) => (
          <EscolherFornecedor
            campo={campo}
            valor={fornecedor}
            onEscolher={(f) => {
              setFornecedor(f);
              err.limparCampo("supplier_id");
              // Fornecedor de propriedade esconde a forma de pagamento: a recusa dela não volta velha.
              if (f?.kind === "propriedade") for (const c of ["payment", "due_date", "down_payment", "installments"] as const) err.limparCampo(c);
            }}
          />
        )}
      </Field>

      <Field label="Data da compra" required id={err.idDe("purchased_at")} error={err.erros.purchased_at}>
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

      <label className="flex items-center gap-2 text-sm text-texto">
        <input
          type="checkbox"
          checked={recebida}
          onChange={(e) => setRecebida(e.target.checked)}
          className="size-4 rounded border-borda-forte"
        />
        Já recebi a mercadoria
      </label>

      <Field label="Itens" required id={err.idDe("items")} error={err.erros.items}>
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3">
            {itens.map((item, n) => {
              const prod = produtos.find((p) => p.id === item.produto);
              const sufixo = prod ? (UNIDADE_BASE_SUFIXO[prod.base_unit] ?? prod.base_unit) : "";
              const saldo = prod && loja ? (prod.saldos_por_loja[loja] ?? { stock_balance: 0, average_cost: null }) : null;
              return (
                <div key={item.key} className="space-y-2 rounded-lg border border-borda p-3">
                  <EscolhaComBusca
                    id={`compra-item-${item.key}-produto`}
                    botaoProps={{ "aria-label": `Produto do item ${n + 1}` }}
                    opcoes={opcoesDeProduto}
                    value={item.produto}
                    onChange={(v) => atualizarItem(item.key, { produto: v, apresentacao: BASE })}
                    textos={TEXTOS_DO_PRODUTO}
                  />

                  {prod && prod.apresentacoes.length > 0 && (
                    <Select
                      value={item.apresentacao}
                      onValueChange={(v) => atualizarItem(item.key, { apresentacao: v })}
                    >
                      <SelectTrigger aria-label={`Apresentação do item ${n + 1}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={BASE}>Em {sufixo} (unidade-base)</SelectItem>
                        {prod.apresentacoes.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <MoneyInput
                      kind="quantidade"
                      unit={item.apresentacao === BASE ? sufixo : "emb."}
                      aria-label={`Quantidade do item ${n + 1}`}
                      placeholder="Quantidade"
                      value={item.qtd}
                      onValueChange={(v) => atualizarItem(item.key, { qtd: v })}
                    />
                    <MoneyInput
                      aria-label={`Valor total do item ${n + 1}`}
                      placeholder="Valor total (R$)"
                      value={item.total}
                      onValueChange={(v) => atualizarItem(item.key, { total: v })}
                    />
                  </div>

                  {saldo &&
                    (saldo.stock_balance > 0 ? (
                      <div className="space-y-1 text-xs text-texto-secundario">
                        <p>
                          Nesta loja o sistema tem {numeroBr(saldo.stock_balance)} {sufixo}
                          {saldo.average_cost !== null ? ` a ${reaisBr(saldo.average_cost)}` : ""}.
                        </p>
                        <p className="text-texto">
                          Se o produto tinha acabado, faça a contagem antes de lançar a compra, senão o custo novo se
                          mistura com esse saldo.
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-texto-secundario">
                        Sem estoque nesta loja: o custo desta compra vira o custo do produto.
                      </p>
                    ))}

                  {itens.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setItens((l) => l.filter((x) => x.key !== item.key));
                        err.limparCampo("items");
                      }}
                    >
                      Remover item
                    </Button>
                  )}
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" onClick={() => setItens((l) => [...l, novoItem()])}>
              Adicionar item
            </Button>
          </div>
        )}
      </Field>

      <Field label="Frete (R$)" id={err.idDe("freight")} error={err.erros.freight} hint="Rateado entre os itens pelo valor.">
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={frete}
            onValueChange={(v) => {
              setFrete(v);
              err.limparCampo("freight");
            }}
          />
        )}
      </Field>

      <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-sm text-texto">
        Total da compra: <strong>{reaisBr(total / 100)}</strong>{" "}
        <span className="text-texto-secundario">
          (itens {reaisBr(totalItens / 100)} + frete {reaisBr(totalFrete / 100)})
        </span>
      </p>

      <CamposDePagamento pg={pg} />
    </FormSheet>
  );
}
