"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import type { CreditoView } from "@/lib/actions/emporio-credito";
import { custoAntecipacaoCent, dividirEmParcelas, taxaDoPagamentoCent } from "@/lib/emporio/cartao";
import { somarDiasUteis } from "@/lib/emporio/dia-util";
import { formatarDocumento } from "@/lib/contatos/cadastro";
import { CPF_DO_EMITENTE_INVALIDO } from "@/lib/emporio/cheque";
import { pctBr } from "./formato";
import { documentoRecusado, mascararDocumentoDoEmitente } from "./cheque-campos";
import { FORMA_ROTULO } from "./venda-rotulos";
import {
  diaDeHoje,
  type CampoDaVenda,
  type ContaPixDaLoja,
  type EstadoDaVenda,
  type FormaDePagamento,
} from "./venda-estado";

/** Antes das formas da loja: o que mais se usa no balcão. */
const FORMAS_ANTES: FormaDePagamento[] = ["dinheiro", "pix"];
/** Depois das formas da loja. */
const FORMAS_DEPOIS: FormaDePagamento[] = ["cheque", "boleto", "fiado"];

/**
 * Número, banco e bom para do cheque (Q354): opcionais no balcão, num bloco
 * recolhido. Abre sozinho quando algum já tem valor, como ao editar a venda.
 */
function DadosDoCheque({
  v,
  p,
  limpar,
}: {
  v: EstadoDaVenda;
  p: EstadoDaVenda["pagamentos"][number];
  limpar: () => void;
}) {
  const [aberto, setAberto] = useState(
    !!(p.chequeNumero || p.chequeBanco || p.chequeBomPara || p.chequeAgencia || p.chequeConta || p.chequeDocumento || p.chequeObs),
  );
  // Q664: o aviso do CPF ou CNPJ aparece ao sair do campo e some ao digitar.
  const [saiuDoDocumento, setSaiuDoDocumento] = useState(false);
  // Q677: o envio barrado liga o mesmo aviso e abre o bloco, se estiver fechado.
  const barrou = v.chequeComDocumentoInvalido === String(p.key);
  const documentoInvalido = (saiuDoDocumento || barrou) && documentoRecusado(p.chequeDocumento);
  if (!aberto && !barrou) {
    return (
      <div className="sm:col-span-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setAberto(true)}>
          Tenho os dados do cheque
        </Button>
      </div>
    );
  }
  return (
    <>
      <div className="space-y-1">
        <label htmlFor={`cheque-numero-${p.key}`} className="text-xs text-texto-secundario">
          Número do cheque
        </label>
        <Input
          id={`cheque-numero-${p.key}`}
          inputMode="numeric"
          autoComplete="off"
          value={p.chequeNumero}
          onChange={(e) => {
            v.atualizarPagamento(p.key, { chequeNumero: e.target.value });
            limpar();
          }}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={`cheque-banco-${p.key}`} className="text-xs text-texto-secundario">
          Banco
        </label>
        <Input
          id={`cheque-banco-${p.key}`}
          autoComplete="off"
          value={p.chequeBanco}
          onChange={(e) => {
            v.atualizarPagamento(p.key, { chequeBanco: e.target.value });
            limpar();
          }}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={`cheque-agencia-${p.key}`} className="text-xs text-texto-secundario">
          Agência
        </label>
        <Input
          id={`cheque-agencia-${p.key}`}
          autoComplete="off"
          value={p.chequeAgencia}
          onChange={(e) => {
            v.atualizarPagamento(p.key, { chequeAgencia: e.target.value });
            limpar();
          }}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={`cheque-conta-${p.key}`} className="text-xs text-texto-secundario">
          Conta
        </label>
        <Input
          id={`cheque-conta-${p.key}`}
          autoComplete="off"
          value={p.chequeConta}
          onChange={(e) => {
            v.atualizarPagamento(p.key, { chequeConta: e.target.value });
            limpar();
          }}
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <label htmlFor={`cheque-documento-${p.key}`} className="text-xs text-texto-secundario">
          CPF ou CNPJ do emitente
        </label>
        <Input
          id={`cheque-documento-${p.key}`}
          inputMode="numeric"
          autoComplete="off"
          value={p.chequeDocumento}
          aria-invalid={documentoInvalido || undefined}
          onBlur={() => setSaiuDoDocumento(true)}
          onChange={(e) => {
            setSaiuDoDocumento(false);
            // O bloco pode estar aberto só por causa de `barrou`, que esta tecla desliga.
            setAberto(true);
            v.atualizarPagamento(p.key, { chequeDocumento: mascararDocumentoDoEmitente(e.target.value) });
            limpar();
          }}
        />
        {documentoInvalido && (
          <p role="alert" className="text-sm text-perigo-tinta">
            {CPF_DO_EMITENTE_INVALIDO}
          </p>
        )}
      </div>
      <div className="space-y-1 sm:col-span-2">
        <label htmlFor={`cheque-obs-${p.key}`} className="text-xs text-texto-secundario">
          Observação
        </label>
        <Input
          id={`cheque-obs-${p.key}`}
          autoComplete="off"
          maxLength={500}
          value={p.chequeObs}
          onChange={(e) => {
            v.atualizarPagamento(p.key, { chequeObs: e.target.value });
            limpar();
          }}
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <label htmlFor={`cheque-bom-para-${p.key}`} className="text-xs text-texto-secundario">
          Bom para (data)
        </label>
        <Input
          id={`cheque-bom-para-${p.key}`}
          type="date"
          value={p.chequeBomPara}
          onChange={(e) => {
            v.atualizarPagamento(p.key, { chequeBomPara: e.target.value });
            limpar();
          }}
        />
      </div>
    </>
  );
}

/**
 * O que a forma rende, antes de enviar (Q89): a taxa, o líquido e o prazo, com a mesma conta do servidor
 * (`taxaDoPagamentoCent`). Sem forma escolhida ou sem taxa para as parcelas, avisa agora em vez de esperar
 * a recusa do servidor. Só informa: quem decide o valor é o campo acima.
 * Q673: quem não vê os valores (`fees_visible` falso) fica só com o aviso da parcela sem taxa.
 */
function InfoDaForma({ v, p }: { v: EstadoDaVenda; p: EstadoDaVenda["pagamentos"][number] }) {
  if (!v.loja || !v.formasCarregadas) return null;
  const forma = v.formaDe(p);
  if (!forma) {
    // O ator e a loja são os mesmos para todas as formas: vale o `fees_visible` de qualquer uma.
    if (!v.formas.some((f) => f.fees_visible)) return null;
    return <p className="text-xs text-texto-secundario">Escolha a forma para ver a taxa.</p>;
  }
  const taxa = v.taxaDe(p);
  if (!taxa) {
    return (
      <p className="rounded-md bg-atencao-suave px-3 py-2 text-xs text-atencao-tinta">
        A forma {forma.name} não tem taxa para {v.parcelasDe(p)}x: cadastre em Configurações.
      </p>
    );
  }
  if (taxa === "oculta") return null;
  const { linha, primeira } = taxa;
  const fixa = linha.fee_fixed > 0 ? ` + ${reaisBr(linha.fee_fixed)}` : "";
  const n = lerNumeroBr(p.valor);
  const dia = primeira.toISOString().slice(0, 10).split("-").reverse().slice(0, 2).join("/");
  if (n === null || n <= 0) {
    return (
      <p className="text-xs text-texto-secundario">
        Taxa {pctBr(linha.fee_pct)}
        {fixa}, 1ª parcela em {dia}.
      </p>
    );
  }
  const valorCent = Math.round(Number((n * 100).toPrecision(12)));
  const liquidoCent = valorCent - taxaDoPagamentoCent(valorCent, linha);

  // Antecipação automática (Q263): a mesma regra do servidor. Só no crédito, ligada, com pct, e a partir da data.
  const pct = forma.auto_anticipation_pct_month;
  const diasUteis = forma.auto_anticipation_business_days;
  const automatica =
    forma.kind !== "debito" &&
    forma.auto_anticipation_enabled &&
    pct !== null &&
    diasUteis !== null &&
    forma.auto_anticipation_since !== null &&
    forma.auto_anticipation_since <= taxa.dia;
  let antecipado: { cai: string; liquidoCent: number } | null = null;
  if (automatica && pct !== null && diasUteis !== null) {
    const cai = somarDiasUteis(new Date(`${taxa.dia}T00:00:00Z`), diasUteis);
    const partes = dividirEmParcelas(liquidoCent, taxa.parcelas);
    const custo = partes.reduce((soma, liq, i) => soma + custoAntecipacaoCent(liq, pct, cai, taxa.datas[i]), 0);
    antecipado = {
      cai: cai.toISOString().slice(0, 10).split("-").reverse().slice(0, 2).join("/"),
      liquidoCent: liquidoCent - custo,
    };
  }
  return (
    <div className="space-y-1">
      <p className="text-xs text-texto-secundario">
        Taxa {pctBr(linha.fee_pct)}
        {fixa}: líquido <strong className="text-texto">{reaisBr(liquidoCent / 100)}</strong>, 1ª parcela em {dia}.
      </p>
      {antecipado && (
        <p className="text-xs text-texto-secundario">
          Antecipado: cai em {antecipado.cai}, líquido estimado{" "}
          <strong className="text-texto">{reaisBr(antecipado.liquidoCent / 100)}</strong>.
        </p>
      )}
    </div>
  );
}

/**
 * Escolha da forma, só na linha de cartão sem forma (a venda antiga que se edita): quem edita escolhe.
 * Com forma, o nome da linha já diz qual é.
 */
function EscolhaDaForma({ v, p, limpar }: { v: EstadoDaVenda; p: EstadoDaVenda["pagamentos"][number]; limpar: () => void }) {
  if (!v.formasCarregadas || v.formaDe(p)) return null;
  return (
    <div className="space-y-1">
      <label htmlFor={`forma-${p.key}`} className="text-xs text-texto-secundario">
        Forma de pagamento
      </label>
      <Select
        value={p.formaId}
        onValueChange={(valor) => {
          // O Radix dispara "" quando o valor some da lista: nunca é escolha de ninguém.
          if (valor === "") return;
          v.atualizarPagamento(p.key, { formaId: valor, parcelas: "1" });
          limpar();
        }}
      >
        <SelectTrigger id={`forma-${p.key}`}>
          <SelectValue placeholder="Escolha a forma" />
        </SelectTrigger>
        <SelectContent>
          {v.formas.map((f) => (
            <SelectItem key={f.id} value={f.id}>
              {f.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * O seletor da conta do PIX (Q314) e, embaixo, o favorecido e o CNPJ da escolhida. Quem chama põe o
 * rótulo e o `id`: no balcão é um rótulo pequeno, no fiado é o `Field` da `bank_account_id`. Com uma
 * conta só o seletor fica travado mostrando o nome; sem nenhuma, avisa e o servidor recusa o envio.
 */
export function ContaPixSelect({
  contas,
  carregadas,
  valor,
  aoMudar,
  id,
  aria,
}: {
  contas: ContaPixDaLoja[];
  carregadas: boolean;
  valor: string;
  aoMudar: (id: string) => void;
  id?: string;
  aria?: Record<string, unknown>;
}) {
  if (!carregadas) return null;
  if (contas.length === 0) {
    return (
      <p
        id={id}
        tabIndex={-1}
        {...aria}
        className="rounded-md bg-atencao-suave px-3 py-2 text-xs text-atencao-tinta"
      >
        Nenhuma conta PIX liberada para esta loja.
      </p>
    );
  }
  const escolhida = contas.find((c) => c.id === valor) ?? null;
  const doc = escolhida?.document ? formatarDocumento(escolhida.document) : "";
  return (
    <div className="space-y-1">
      <Select
        value={valor}
        disabled={contas.length === 1}
        onValueChange={(novo) => {
          // O Radix dispara "" quando o valor some da lista: nunca é escolha de ninguém.
          if (novo !== "") aoMudar(novo);
        }}
      >
        <SelectTrigger id={id} {...aria}>
          <SelectValue placeholder="Escolha a conta" />
        </SelectTrigger>
        <SelectContent>
          {contas.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {escolhida && (escolhida.beneficiary || doc) && (
        <p className="text-xs text-texto-secundario">
          {[escolhida.beneficiary, doc ? `CNPJ ${doc}` : ""].filter(Boolean).join(", ")}
        </p>
      )}
    </div>
  );
}

/** "Fiado em aberto: R$ X de R$ L · Bloqueado: vencido há N dias". Só informa. */
function AvisoDoFiado({ credito }: { credito: CreditoView }) {
  const situacao =
    credito.status === "bloqueado_por_atraso"
      ? ` · Bloqueado: vencido há ${credito.oldest_overdue?.days ?? credito.block_after_days} dias`
      : credito.status === "no_limite"
        ? " · No limite"
        : "";
  return (
    <p
      className={
        credito.status === "em_dia" ? "text-xs text-texto-secundario" : "text-xs font-medium text-atencao-tinta"
      }
    >
      Fiado em aberto: {reaisBr(credito.owed_total)}
      {credito.limit !== null ? ` de ${reaisBr(credito.limit)}` : ""}
      {situacao}
    </p>
  );
}

/**
 * O campo Pagamento: as formas, uma linha por pagamento e o fechamento da conta. O `id` é o da API
 * (`payments`). `aoAdicionarForma` roda depois de a forma entrar.
 */
export function CampoDoPagamento({
  v,
  erros,
  idDe,
  limpar,
  creditoDoFiado,
  aoAdicionarForma,
  teclaDoPagamento,
}: {
  v: EstadoDaVenda;
  erros: Partial<Record<CampoDaVenda, string>>;
  idDe: (campo: CampoDaVenda) => string;
  limpar: (campo: CampoDaVenda) => void;
  creditoDoFiado?: CreditoView | null;
  aoAdicionarForma?: (kind: string) => void;
  /** A tecla do atalho do pagamento (um `TeclaDoAtalho`): posta na linha do rótulo; sem ela, nada muda. */
  teclaDoPagamento?: ReactNode;
}) {
  const hoje = diaDeHoje();
  const campo = (
      <Field label="Pagamento" required={v.aPagarCent > 0} id={idDe("payments")} error={erros.payments}>
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {FORMAS_ANTES.map((k, n) => (
                <Button
                  key={k}
                  data-atalho={n === 0 ? "forma-de-pagamento" : undefined}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    v.adicionarPagamento(k);
                    limpar("payments");
                    aoAdicionarForma?.(k);
                  }}
                >
                  + {FORMA_ROTULO[k]}
                </Button>
              ))}
              {v.formas.map((f) => (
                <Button
                  key={f.id}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    v.adicionarPagamento("forma", f.id);
                    limpar("payments");
                    aoAdicionarForma?.("forma");
                  }}
                >
                  + {f.name}
                </Button>
              ))}
              {FORMAS_DEPOIS.map((k) => (
                <Button
                  key={k}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={k === "fiado" && v.pagamentos.some((p) => p.kind === "fiado")}
                  onClick={() => {
                    v.adicionarPagamento(k);
                    limpar("payments");
                    aoAdicionarForma?.(k);
                  }}
                >
                  + {FORMA_ROTULO[k]}
                </Button>
              ))}
            </div>
            {/* Sem loja a tela nem busca as formas: avisa, em vez de mostrar só os botões fixos (16/12, Agromax). */}
            {!v.loja && (
              <p className="rounded-md bg-atencao-suave px-3 py-2 text-xs text-atencao-tinta">
                Escolha a loja para ver as formas de cartão.
              </p>
            )}
            {v.loja && v.formasComErro && (
              <p className="rounded-md bg-atencao-suave px-3 py-2 text-xs text-atencao-tinta">
                Não foi possível carregar as formas de cartão desta loja. Recarregue a página para tentar de novo.
              </p>
            )}
            {v.formasCarregadas && v.formas.length === 0 && (
              <p className="rounded-md bg-atencao-suave px-3 py-2 text-xs text-atencao-tinta">
                Cadastre as formas de pagamento em Configurações.
              </p>
            )}

            {v.pagamentos.map((p) => (
              <div key={p.key} className="space-y-2 rounded-lg border border-borda bg-superficie-afundada p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-texto">{v.rotuloDoPagamento(p)}</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remover pagamento em ${v.rotuloDoPagamento(p)}`}
                    onClick={() => {
                      v.removerPagamento(p.key);
                      limpar("payments");
                    }}
                  >
                    Remover
                  </Button>
                </div>
                <MoneyInput
                  hideEcho
                  aria-label={`Valor em ${v.rotuloDoPagamento(p)} (R$)`}
                  placeholder="Valor (R$)"
                  value={p.valor}
                  onValueChange={(valor) => {
                    v.atualizarPagamento(p.key, { valor });
                    limpar("payments");
                  }}
                />
                {p.kind === "forma" && v.opcoesDeParcelas(p).length > 1 && (
                  <div className="space-y-1">
                    <label htmlFor={`parcelas-${p.key}`} className="text-xs text-texto-secundario">
                      Número de parcelas
                    </label>
                    <Select
                      value={p.parcelas}
                      onValueChange={(valor) => {
                        v.atualizarPagamento(p.key, { parcelas: valor });
                        limpar("payments");
                      }}
                    >
                      <SelectTrigger id={`parcelas-${p.key}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {v.opcoesDeParcelas(p).map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n}x
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {p.kind === "pix" && (
                  <div className="space-y-1">
                    <label htmlFor={`conta-pix-${p.key}`} className="text-xs text-texto-secundario">
                      Conta do PIX
                    </label>
                    <ContaPixSelect
                      id={`conta-pix-${p.key}`}
                      contas={v.opcoesDeContaPix(p)}
                      carregadas={v.contasPixCarregadas}
                      valor={v.contaPixDe(p)}
                      aoMudar={(conta) => {
                        v.atualizarPagamento(p.key, { contaPixId: conta, contaPixNome: "" });
                        limpar("payments");
                      }}
                    />
                  </div>
                )}
                {p.kind === "forma" && (
                  <>
                    <EscolhaDaForma v={v} p={p} limpar={() => limpar("payments")} />
                    <InfoDaForma v={v} p={p} />
                  </>
                )}
                {p.kind === "cheque" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1 sm:col-span-2">
                      <label htmlFor={`cheque-titular-${p.key}`} className="text-xs text-texto-secundario">
                        Em nome de
                      </label>
                      <Input
                        id={`cheque-titular-${p.key}`}
                        autoComplete="off"
                        value={p.chequeTitular}
                        onChange={(e) => {
                          v.atualizarPagamento(p.key, { chequeTitular: e.target.value, chequeTitularEditado: true });
                          limpar("payments");
                        }}
                      />
                      <p className="text-xs text-texto-secundario">Cheque de terceiros: troque o nome.</p>
                    </div>
                    <DadosDoCheque v={v} p={p} limpar={() => limpar("payments")} />
                    {(!v.cliente || v.cliente.fixed) && (
                      <p className="text-xs text-atencao-tinta sm:col-span-2">
                        O cheque precisa de um cliente: escolha acima.
                      </p>
                    )}
                  </div>
                )}
                {p.kind === "boleto" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor={`boleto-vencimento-${p.key}`} className="text-xs text-texto-secundario">
                        Vencimento
                      </label>
                      <Input
                        id={`boleto-vencimento-${p.key}`}
                        type="date"
                        min={hoje}
                        value={p.vencimento}
                        onChange={(e) => {
                          v.atualizarPagamento(p.key, { vencimento: e.target.value });
                          limpar("payments");
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`boleto-numero-${p.key}`} className="text-xs text-texto-secundario">
                        Número do boleto (opcional)
                      </label>
                      <Input
                        id={`boleto-numero-${p.key}`}
                        autoComplete="off"
                        value={p.boletoNumero}
                        onChange={(e) => {
                          v.atualizarPagamento(p.key, { boletoNumero: e.target.value });
                          limpar("payments");
                        }}
                      />
                    </div>
                    {(!v.cliente || v.cliente.fixed) && (
                      <p className="text-xs text-atencao-tinta sm:col-span-2">
                        O boleto precisa de um cliente: escolha acima.
                      </p>
                    )}
                  </div>
                )}
                {p.kind === "fiado" && (
                  <div className="space-y-1">
                    <label htmlFor={`vencimento-${p.key}`} className="text-xs text-texto-secundario">
                      Vence em (opcional)
                    </label>
                    <Input
                      id={`vencimento-${p.key}`}
                      type="date"
                      value={p.vencimento}
                      onChange={(e) => v.atualizarPagamento(p.key, { vencimento: e.target.value })}
                    />
                    {creditoDoFiado && p.vencimento === "" && (
                      <p className="text-xs text-texto-secundario">
                        Sem data, vence em {creditoDoFiado.suggested_due_date.split("-").reverse().join("/")}
                      </p>
                    )}
                    {creditoDoFiado && <AvisoDoFiado credito={creditoDoFiado} />}
                  </div>
                )}
              </div>
            ))}

            {/* `empty:hidden`: sem item nem pagamento o resumo não tem filho, e a caixa vazia aparecia como uma faixa clara. */}
            <div className="space-y-1 rounded-lg bg-superficie-afundada px-3 py-2 text-sm empty:hidden" aria-live="polite">
              {v.freteCent > 0 && (
                <p className="text-texto-secundario">
                  Itens {reaisBr(v.totalCent / 100)} + frete {reaisBr(v.freteCent / 100)}. Total com frete:{" "}
                  <strong className="text-texto">{reaisBr((v.totalCent + v.freteCent) / 100)}</strong>
                </p>
              )}
              {v.creditoCent > 0 && v.creditoCobrado && (
                <p className="text-texto-secundario">
                  Crédito do franqueado {reaisBr(v.creditoCent / 100)} (fora do faturamento). Total a pagar:{" "}
                  <strong className="text-texto">
                    {reaisBr((v.totalCent + v.freteCent + v.creditoCent) / 100)}
                  </strong>
                </p>
              )}
              {v.creditoCent > 0 && !v.creditoCobrado && (
                <p className="text-texto-secundario">
                  Crédito do franqueado {reaisBr(v.creditoCent / 100)} (pago pela loja, não cobrado do cliente).
                </p>
              )}
              {v.totalCent > 0 && v.aPagarCent !== v.totalCent + v.freteCent + (v.creditoCobrado ? v.creditoCent : 0) && (
                <p className="text-texto-secundario">
                  Valor da troca abatido: {reaisBr((v.totalCent + v.freteCent + (v.creditoCobrado ? v.creditoCent : 0) - v.aPagarCent) / 100)}. A pagar:{" "}
                  <strong className="text-texto">{reaisBr(v.aPagarCent / 100)}</strong>
                </p>
              )}
              {v.faltaCent > 0 && v.pagamentos.length > 0 && (
                <p className="text-atencao-tinta">Falta {reaisBr(v.faltaCent / 100)}.</p>
              )}
              {v.trocoCent > 0 && (
                <p className="text-texto">
                  Troco: <strong>{reaisBr(v.trocoCent / 100)}</strong>
                </p>
              )}
              {v.faltaCent === 0 && v.trocoCent === 0 && v.pagamentos.length > 0 && (
                <p className="text-sucesso-tinta">Pagamento fechado.</p>
              )}
              {v.pagamentos.length === 0 && v.aPagarCent > 0 && (
                <p className="text-texto-secundario">Escolha como o cliente vai pagar.</p>
              )}
            </div>
          </div>
        )}
      </Field>
  );
  // A tecla fica solta à direita da linha do rótulo (fora do `<label>`, para o nome do campo não mudar).
  return teclaDoPagamento ? (
    <div className="relative">
      {teclaDoPagamento}
      {campo}
    </div>
  ) : (
    campo
  );
}
