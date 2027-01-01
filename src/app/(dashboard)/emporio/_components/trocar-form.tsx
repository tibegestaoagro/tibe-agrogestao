"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import { DevolucaoItens, montarDevolvidos, type EscolhaDevolucao, type ItemDevolvivel } from "./devolucao-itens";
import { VendaCampos } from "./venda-campos";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";
import { useVenda, type CampoDaVenda, type LimiteDaLoja, type PrecosVenda, type ProdutoVenda } from "./venda-estado";
import type { ClienteEscolhido } from "@/lib/emporio/cliente-escolhido";
import type { TrocaView } from "@/lib/actions/emporio-vendas";

// Ordem visual, de cima para baixo. Na troca o servidor recusa os itens
// devolvidos em `items_devolvidos` e os da venda nova em `items`.
const ORDEM = [
  "items_devolvidos",
  "amount",
  "items",
  "discount_authorization",
  "customer_id",
  "payments",
  "cash_register_id",
  "reason",
] as const;
type Campo = (typeof ORDEM)[number];

const SO_DO_BALCAO: CampoDaVenda[] = ["establishment_id", "freight_amount", "origin", "order_discount_amount"];

const VAZIA: EscolhaDevolucao = { qtds: {}, avarias: {} };

/**
 * Troca: devolução mais venda nova, numa operação só. A venda nova usa o mesmo
 * formulário do balcão (`VendaCampos`), com a loja da venda de origem, e o
 * valor devolvido abate o que o cliente paga (o excesso sai da gaveta).
 */
export function TrocarForm({
  vendaId,
  lojaId,
  lojaNome,
  itensDevolviveis,
  produtos,
  precos,
  consumidorFinal,
  clienteInicial,
  permitirCadastro = true,
  caixas,
  usuarioId,
  limite,
}: {
  /** O limite de desconto da loja da venda e se quem troca é gestor dela (resolvido no servidor). */
  limite: LimiteDaLoja;
  caixas: CaixaDaLoja[];
  usuarioId: string;
  vendaId: string;
  lojaId: string;
  lojaNome: string;
  itensDevolviveis: ItemDevolvivel[];
  produtos: ProdutoVenda[];
  precos: PrecosVenda;
  consumidorFinal: { id: string; name: string };
  /** O cliente da venda de origem, se ainda ativo. */
  clienteInicial: ClienteEscolhido | null;
  /** "Cadastrar novo cliente" dentro da troca: o `FormSheet` ignora o submit do painel filho. */
  permitirCadastro?: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "troca-venda");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [escolha, setEscolha] = useState<EscolhaDevolucao>(VAZIA);
  const [motivo, setMotivo] = useState("");
  const abertos = abertosDaLoja(caixas, lojaId);
  const [caixa, setCaixa] = useState(() => caixaInicial(abertos, usuarioId));
  // A troca sempre mexe no caixa (venda nova e diferença): pede o campo com 0 ou 2+ abertos.
  const mostrarCaixa = abertos.length !== 1 || !!err.erros.cash_register_id;

  const devolvidos = montarDevolvidos(itensDevolviveis, escolha);
  const devolvidoCent = devolvidos.ok ? devolvidos.totalCent + devolvidos.creditoCent : 0;
  const v = useVenda({
    produtos,
    precos,
    lojaInicial: lojaId,
    clienteInicial,
    abatimentoCent: devolvidoCent,
    limites: { [lojaId]: limite },
  });

  async function submit() {
    const m = v.montar(false);
    const novos: Partial<Record<Campo, string>> = {};
    if (!devolvidos.ok) novos.items_devolvidos = devolvidos.erro;
    if (m.novos.items) novos.items = m.novos.items;
    if (m.novos.discount_authorization) novos.discount_authorization = m.novos.discount_authorization;
    if (m.novos.customer_id) novos.customer_id = m.novos.customer_id;
    if (m.novos.payments) novos.payments = m.novos.payments;
    if (abertos.length > 1 && !caixa) novos.cash_register_id = "Escolha o caixa da troca.";
    if (Object.keys(novos).length > 0 || !devolvidos.ok || !m.corpo) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    if (v.barrarChequeComDocumentoInvalido()) return;
    const assinatura = JSON.stringify([devolvidos.itens, m.assinatura, motivo.trim()]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost<TrocaView>(`/api/v1/emporio/sales/${vendaId}/exchange`, {
      operation_key: chave.current.key,
      items_devolvidos: devolvidos.itens,
      reason: motivo.trim() || null,
      cash_register_id: caixa || null,
      venda: m.corpo,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      // O desconto da venda nova passou do limite, ou a autorização não vale: abre o pedido ao gestor.
      if (res.code === "DISCOUNT_ABOVE_LIMIT" || res.code === "DISCOUNT_AUTHORIZATION_INVALID") {
        if (res.code === "DISCOUNT_AUTHORIZATION_INVALID") v.soltarAutorizacao();
        v.definirPedidoAberto(true);
      }
      return;
    }
    chave.current = null;
    // Q623: a troca já foi gravada; a falta na gaveta só pede conferência.
    if ((res.data.cash_shortfall ?? 0) > 0) {
      aviso.atencao("A gaveta não tem esse valor. A troca foi registrada: confira o caixa.");
    } else {
      aviso.sucesso("Troca registrada.");
    }
    setOpen(false);
    setEscolha(VAZIA);
    setMotivo("");
    v.reiniciar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button variant="outline">Trocar</Button>}
      title="Trocar mercadoria"
      description={`Devolução na ${lojaNome} e venda nova, juntas. O valor devolvido abate o que o cliente paga.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Registrar troca"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="O que o cliente devolve" required id={err.idDe("items_devolvidos")} error={err.erros.items_devolvidos}>
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria}>
            <DevolucaoItens
              itens={itensDevolviveis}
              escolha={escolha}
              aoMudar={(nova) => {
                setEscolha(nova);
                err.limparCampo("items_devolvidos");
                err.limparCampo("amount");
              }}
            />
          </div>
        )}
      </Field>

      <Field label="Valor devolvido" id={err.idDe("amount")} error={err.erros.amount}>
        {({ id, ...aria }) => (
          <p id={id} tabIndex={-1} {...aria} className="text-lg font-semibold text-texto">
            {reaisBr(devolvidoCent / 100)}
          </p>
        )}
      </Field>

      <VendaCampos
        v={v}
        produtos={produtos}
        lojas={[{ id: lojaId, name: lojaNome }]}
        consumidorFinal={consumidorFinal}
        permitirCadastro={permitirCadastro}
        erros={err.erros}
        idDe={(c: CampoDaVenda) => (SO_DO_BALCAO.includes(c) ? c : err.idDe(c as Campo))}
        limpar={(c: CampoDaVenda) => {
          // Frete, origem e desconto no total só existem no balcão; a troca não os renderiza.
          if (!SO_DO_BALCAO.includes(c)) err.limparCampo(c as Campo);
        }}
        lojaFixa
      />

      {mostrarCaixa && (
        <Field
          label="Caixa da troca"
          required={abertos.length > 1}
          id={err.idDe("cash_register_id")}
          error={err.erros.cash_register_id}
        >
          {({ id, ...aria }) => (
            <CaixaDaOperacao
              lojaId={lojaId}
              id={id}
              aria={aria}
              abertos={abertos}
              valor={caixa}
              aoMudar={(v) => {
                setCaixa(v);
                err.limparCampo("cash_register_id");
              }}
            />
          )}
        </Field>
      )}

      <Field label="Motivo da troca" id={err.idDe("reason")} error={err.erros.reason} hint="Opcional.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
