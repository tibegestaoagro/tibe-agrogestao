"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiGet, apiPost } from "@/lib/client-api";
import { cnpjValido, cpfValido, formatarDocumento, normalizarCnpj } from "@/lib/contatos/cadastro";
import { lerChaveDigitada, ufDaChave } from "@/lib/emporio/nfe/digitada";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { ROTULO_DO_FRETE } from "./notas-textos";

/**
 * "Lançar nota impressa" (Q655): a nota digitada do papel. A chave é lida aqui só para mostrar o que ela diz e achar
 * o fornecedor; quem confere de verdade é o servidor.
 */

// Ordem visual, de cima para baixo. O `emitter_document` só aparece na nota avulsa, logo depois da chave.
const ORDEM = [
  "access_key",
  "emitter_document",
  "company_id",
  "supplier_name",
  "issued_on",
  "operation_nature",
  "items",
  "freight",
  "discount",
  "other_expenses",
  "total_invoice",
  "installments",
  "carrier_name",
  "carrier_document",
  "freight_payer",
  "notes",
] as const;
type Campo = (typeof ORDEM)[number];

type Empresa = { id: string; name: string; document: string | null };
type ItemLinha = {
  key: number;
  code: string;
  comCodigo: boolean;
  description: string;
  cfop: string;
  ncm: string;
  unit: string;
  qtd: string;
  unitario: string;
  valor: string;
  /** O usuário mexeu no valor: a sugestão (quantidade vezes unitário) para de sobrescrever. */
  valorEditado: boolean;
};
type ParcelaLinha = { key: number; number: string; vencimento: string; valor: string };
type Consulta = { documento: string; resultado: { name: string } | null | "erro" };

const NENHUM = "nenhum";
const FRETES = Object.keys(ROTULO_DO_FRETE) as (keyof typeof ROTULO_DO_FRETE)[];
const MAXIMO_DE_ITENS = 200;

const CLASSE_TEXTAREA =
  "flex min-h-20 w-full rounded-lg border border-borda-campo bg-superficie px-3 py-2 text-base shadow-sm " +
  "transition-colors placeholder:text-texto-discreto sm:text-sm " +
  "focus-visible:outline-none focus-visible:border-primaria-tinta focus-visible:ring-2 focus-visible:ring-primaria-tinta/40";

const centavos = (v: number) => Math.round(v * 100);
// Só as empresas com CNPJ chegam aqui (a nota é da empresa pelo CNPJ). Sem nenhuma, a lista fica vazia, e a frase diz
// o caminho, em vez de só pedir para escolher.
const SEM_EMPRESA_COM_CNPJ =
  "Nenhuma empresa desta conta tem CNPJ cadastrado. Para lançar notas, o dono ou o gerente geral precisa cadastrar o CNPJ em Configurações > Empresas.";

// Sem pontuação, mas com as letras: o CNPJ alfanumérico da Receita é válido (o CPF continua só com dígitos).
const documentoLimpo = normalizarCnpj;

/** Vazio ou ilegível: 0, para o total ao vivo não quebrar enquanto se digita. */
function valorOuZero(bruto: string): number {
  const v = lerNumeroBr(bruto);
  return v === null ? 0 : v;
}

function Rotulo({ texto, className, children }: { texto: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block space-y-1 ${className ?? ""}`}>
      <span className="text-xs text-texto-secundario">{texto}</span>
      {children}
    </label>
  );
}

export function NotaDigitadaForm({
  empresas,
  chaveInicial = "",
  abreSozinho = true,
  rotulo = "Lançar nota impressa",
}: {
  empresas: Empresa[];
  /** O `?digitar=<chave>` da URL, já conferida pela página: o painel abre sozinho com ela. */
  chaveInicial?: string;
  /** false no Bipar (Q551): a chave já vem preenchida, mas quem abre é o botão. */
  abreSozinho?: boolean;
  /** O texto do botão que abre o painel. */
  rotulo?: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "nota-digitada");
  const [open, setOpen] = useState(abreSozinho && chaveInicial !== "");
  const [loading, setLoading] = useState(false);
  const contador = useRef(1);
  const proximo = () => {
    contador.current += 1;
    return contador.current;
  };
  const novoItem = (): ItemLinha => ({
    key: proximo(),
    code: "",
    comCodigo: false,
    description: "",
    cfop: "",
    ncm: "",
    unit: "",
    qtd: "",
    unitario: "",
    valor: "",
    valorEditado: false,
  });

  const [chave, setChave] = useState(chaveInicial);
  const [repetidaId, setRepetidaId] = useState<string | null>(null);
  const [emitente, setEmitente] = useState("");
  const [empresa, setEmpresa] = useState(empresas.length === 1 ? empresas[0].id : "");
  const [fornecedor, setFornecedor] = useState("");
  const [emissao, setEmissao] = useState("");
  const [natureza, setNatureza] = useState("");
  const [itens, setItens] = useState<ItemLinha[]>([
    { key: 1, code: "", comCodigo: false, description: "", cfop: "", ncm: "", unit: "", qtd: "", unitario: "", valor: "", valorEditado: false },
  ]);
  const [frete, setFrete] = useState("");
  const [desconto, setDesconto] = useState("");
  const [outras, setOutras] = useState("");
  const [totalImpresso, setTotalImpresso] = useState("");
  const [parcelas, setParcelas] = useState<ParcelaLinha[]>([]);
  const [transportadora, setTransportadora] = useState("");
  const [docTransportadora, setDocTransportadora] = useState("");
  const [fretePor, setFretePor] = useState("");
  const [anotacao, setAnotacao] = useState("");
  const [consulta, setConsulta] = useState<Consulta | null>(null);

  const lida = useMemo(() => lerChaveDigitada(chave), [chave]);
  const dadosDaChave = lida.ok ? lida.data : null;
  const avulsa = dadosDaChave?.avulsa ?? false;

  /** O documento de quem vendeu, quando já dá para procurar o fornecedor: o da chave, ou o digitado na avulsa. */
  const documentoDoFornecedor = useMemo(() => {
    if (!dadosDaChave) return null;
    if (!dadosDaChave.avulsa) return dadosDaChave.emitente.documento;
    const d = documentoLimpo(emitente);
    return cnpjValido(d) || cpfValido(d) ? d : null;
  }, [dadosDaChave, emitente]);

  useEffect(() => {
    if (!documentoDoFornecedor || !open) return;
    let vivo = true;
    void apiGet<{ id: string; name: string } | null>(
      `/api/v1/emporio/received-invoices/manual/supplier?document=${documentoDoFornecedor}`,
    ).then((res) => {
      if (!vivo) return;
      setConsulta({ documento: documentoDoFornecedor, resultado: res.ok ? (res.data ? { name: res.data.name } : null) : "erro" });
    });
    return () => {
      vivo = false;
    };
  }, [documentoDoFornecedor, open]);

  const achado =
    documentoDoFornecedor && consulta?.documento === documentoDoFornecedor && consulta.resultado && consulta.resultado !== "erro"
      ? consulta.resultado
      : null;

  const totalItens = itens.reduce((s, i) => s + centavos(valorOuZero(i.valor)), 0);
  const total = totalItens + centavos(valorOuZero(frete)) + centavos(valorOuZero(outras)) - centavos(valorOuZero(desconto));

  function atualizarItem(key: number, mudanca: Partial<ItemLinha>) {
    setItens((lista) =>
      lista.map((i) => {
        if (i.key !== key) return i;
        const novo = { ...i, ...mudanca };
        if (!novo.valorEditado && ("qtd" in mudanca || "unitario" in mudanca)) {
          const q = lerNumeroBr(novo.qtd);
          const u = lerNumeroBr(novo.unitario);
          novo.valor = q !== null && u !== null ? (centavos(q * u) / 100).toFixed(2).replace(".", ",") : "";
        }
        return novo;
      }),
    );
    err.limparCampo("items");
  }

  function atualizarParcela(key: number, mudanca: Partial<ParcelaLinha>) {
    setParcelas((lista) => lista.map((p) => (p.key === key ? { ...p, ...mudanca } : p)));
    err.limparCampo("installments");
  }

  function limparTudo() {
    err.limparTudo();
    setChave("");
    setRepetidaId(null);
    setEmitente("");
    setEmpresa(empresas.length === 1 ? empresas[0].id : "");
    setFornecedor("");
    setEmissao("");
    setNatureza("");
    setItens([novoItem()]);
    setFrete("");
    setDesconto("");
    setOutras("");
    setTotalImpresso("");
    setParcelas([]);
    setTransportadora("");
    setDocTransportadora("");
    setFretePor("");
    setAnotacao("");
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!chave.trim()) novos.access_key = "Informe a chave de acesso da nota.";
    else if (!lida.ok) novos.access_key = lida.message;

    // Campo que some da tela não é cobrado: o CNPJ de quem vendeu só existe na nota avulsa, e o nome só sem fornecedor achado.
    let docEmitente: string | null = null;
    if (avulsa) {
      docEmitente = documentoLimpo(emitente);
      if (!(cnpjValido(docEmitente) || cpfValido(docEmitente))) {
        novos.emitter_document = "Informe o CNPJ ou CPF de quem vendeu, como está no quadro do emitente.";
      }
    }
    if (!empresa) novos.company_id = empresas.length === 0 ? SEM_EMPRESA_COM_CNPJ : "Escolha a empresa que recebeu a nota.";
    if (!achado && !fornecedor.trim()) novos.supplier_name = "Informe o nome do fornecedor.";
    if (!emissao) novos.issued_on = "Informe a data de emissão da nota.";

    const itensApi: {
      code: string | null;
      description: string;
      cfop: string;
      ncm: string | null;
      unit: string;
      quantity: number;
      unit_price: number;
      amount: number;
    }[] = [];
    for (const [n, i] of itens.entries()) {
      const q = lerNumeroBr(i.qtd);
      const u = lerNumeroBr(i.unitario);
      const v = lerNumeroBr(i.valor);
      const rotulo = `Item ${n + 1}: `;
      // Q656: o NCM é opcional e vale com os pontos como vêm impressos.
      const ncm = i.ncm.replace(/[\s.]/g, "");
      if (!i.description.trim()) novos.items = `${rotulo}informe a descrição.`;
      else if (!/^\d{4}$/.test(i.cfop.trim())) novos.items = `${rotulo}o CFOP tem 4 números.`;
      else if (ncm && !/^\d{8}$/.test(ncm)) novos.items = `${rotulo}o NCM tem 8 números.`;
      else if (!i.unit.trim()) novos.items = `${rotulo}informe a unidade.`;
      else if (q === null || q <= 0) novos.items = `${rotulo}a quantidade precisa ser maior que zero.`;
      else if (u === null || u < 0) novos.items = `${rotulo}informe o valor unitário.`;
      else if (v === null || v < 0) novos.items = `${rotulo}informe o valor do item.`;
      if (novos.items) break;
      itensApi.push({
        code: i.code.trim() || null,
        description: i.description.trim(),
        cfop: i.cfop.trim(),
        ncm: ncm || null,
        unit: i.unit.trim(),
        quantity: q as number,
        unit_price: u as number,
        amount: v as number,
      });
    }

    const dinheiro = (bruto: string, campo: "freight" | "discount" | "other_expenses" | "total_invoice") => {
      if (bruto.trim() === "") return null;
      const v = lerNumeroBr(bruto);
      if (v === null || v < 0) {
        novos[campo] = "Não consegui ler esse valor.";
        return null;
      }
      return v;
    };
    const valorFrete = dinheiro(frete, "freight");
    const valorDesconto = dinheiro(desconto, "discount");
    const valorOutras = dinheiro(outras, "other_expenses");
    const valorTotal = dinheiro(totalImpresso, "total_invoice");

    const parcelasApi: { number: string | null; due_date: string; amount: number }[] = [];
    for (const [n, p] of parcelas.entries()) {
      const v = lerNumeroBr(p.valor);
      if (!p.vencimento) novos.installments = `Parcela ${n + 1}: informe o vencimento.`;
      else if (v === null || v <= 0) novos.installments = `Parcela ${n + 1}: o valor precisa ser maior que zero.`;
      if (novos.installments) break;
      parcelasApi.push({ number: p.number.trim() || null, due_date: p.vencimento, amount: v as number });
    }

    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setRepetidaId(null);
    setLoading(true);
    const res = await apiPost<{ id: string }>("/api/v1/emporio/received-invoices/manual", {
      access_key: chave.trim(),
      company_id: empresa,
      ...(achado ? {} : { supplier_name: fornecedor.trim() }),
      ...(avulsa ? { emitter_document: docEmitente } : {}),
      issued_on: emissao,
      operation_nature: natureza.trim() || null,
      items: itensApi,
      freight: valorFrete,
      discount: valorDesconto,
      other_expenses: valorOutras,
      total_invoice: valorTotal,
      installments: parcelasApi,
      carrier_name: transportadora.trim() || null,
      carrier_document: docTransportadora.trim() || null,
      freight_payer: fretePor || null,
      notes: anotacao.trim() || null,
    });
    setLoading(false);
    if (!res.ok) {
      if (res.code === "NFE_REPETIDA" && typeof res.details?.id === "string") setRepetidaId(res.details.id);
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Nota guardada.");
    setOpen(false);
    limparTudo();
    router.push(`/emporio/compras/notas/${res.data.id}`);
  }

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          {rotulo}
        </Button>
      }
      title="Lançar nota impressa"
      description="Digite a nota a partir do papel (o DANFE). A nota entra como pendente e não cria nada até ser lançada."
      open={open}
      onOpenChange={setOpen}
      onSubmit={submit}
      submitLabel="Guardar a nota"
      submitPendingLabel="Guardando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field
        label="Chave de acesso"
        required
        id={err.idDe("access_key")}
        error={err.erros.access_key}
        hint="Bipe ou digite os 44 caracteres. Pode ser com espaços, como vêm impressos na nota."
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={chave}
            autoComplete="off"
            inputMode="text"
            onChange={(e) => {
              setChave(e.target.value);
              setRepetidaId(null);
              err.limparCampo("access_key");
            }}
          />
        )}
      </Field>
      {repetidaId && (
        <p className="text-sm">
          <Link href={`/emporio/compras/notas/${repetidaId}`} className="font-medium text-texto-marca hover:underline">
            Abrir a nota
          </Link>
        </p>
      )}

      {dadosDaChave && (
        <dl className="space-y-1 rounded-lg border border-borda bg-superficie px-3 py-2 text-sm" aria-label="O que a chave diz">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-texto-secundario">{avulsa ? "CNPJ na chave (da Fazenda):" : "Emitente:"}</dt>
            <dd className="text-texto">{formatarDocumento(dadosDaChave.emitente.documento)}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-texto-secundario">Nota:</dt>
            <dd className="text-texto">
              nº {dadosDaChave.numero}, série {dadosDaChave.serie}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-texto-secundario">UF e mês:</dt>
            <dd className="text-texto">
              {ufDaChave(dadosDaChave.uf_codigo) ?? "UF desconhecida"}, {dadosDaChave.aamm.slice(2)}/20{dadosDaChave.aamm.slice(0, 2)}
            </dd>
          </div>
        </dl>
      )}

      {avulsa && (
        <Field
          label="CNPJ ou CPF de quem vendeu"
          required
          id={err.idDe("emitter_document")}
          error={err.erros.emitter_document}
          hint="Nota avulsa: a chave traz o CNPJ da Fazenda que emitiu. Informe o de quem vendeu, como está no quadro do emitente."
        >
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              value={emitente}
              autoComplete="off"
              inputMode="numeric"
              onChange={(e) => {
                setEmitente(e.target.value);
                err.limparCampo("emitter_document");
              }}
            />
          )}
        </Field>
      )}

      <Field
        label="Empresa que recebeu"
        required
        id={err.idDe("company_id")}
        error={err.erros.company_id}
        hint={empresas.length === 0 ? SEM_EMPRESA_COM_CNPJ : undefined}
      >
        {({ id, ...aria }) => (
          <Select
            value={empresa}
            onValueChange={(v) => {
              setEmpresa(v);
              err.limparCampo("company_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              {empresas.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}
                  {e.document ? ` (${formatarDocumento(e.document)})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      {achado ? (
        <p className="text-sm text-texto">
          <span className="text-texto-secundario">Fornecedor:</span> {achado.name}
        </p>
      ) : (
        <Field
          label="Nome do fornecedor"
          required
          id={err.idDe("supplier_name")}
          error={err.erros.supplier_name}
          hint="Se o CNPJ já está em Fornecedores, o nome cadastrado é usado."
        >
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              value={fornecedor}
              autoComplete="off"
              onChange={(e) => {
                setFornecedor(e.target.value);
                err.limparCampo("supplier_name");
              }}
            />
          )}
        </Field>
      )}

      <Field label="Data de emissão" required id={err.idDe("issued_on")} error={err.erros.issued_on} hint="O mês e o ano batem com os da chave.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={emissao}
            onChange={(e) => {
              setEmissao(e.target.value);
              err.limparCampo("issued_on");
            }}
          />
        )}
      </Field>

      <Field label="Natureza da operação" id={err.idDe("operation_nature")} error={err.erros.operation_nature} hint="Como está impresso na nota. Opcional.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={natureza}
            maxLength={60}
            onChange={(e) => {
              setNatureza(e.target.value);
              err.limparCampo("operation_nature");
            }}
          />
        )}
      </Field>

      <Field label="Itens" required id={err.idDe("items")} error={err.erros.items}>
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3">
            {itens.map((item, n) => (
              <div key={item.key} className="space-y-2 rounded-lg border border-borda p-3">
                <p className="text-sm font-medium text-texto">Item {n + 1}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                  <Rotulo texto="Descrição" className="col-span-2 sm:col-span-6">
                    <Input
                      value={item.description}
                      autoComplete="off"
                      onChange={(e) => atualizarItem(item.key, { description: e.target.value })}
                    />
                  </Rotulo>
                  <Rotulo texto="CFOP" className="sm:col-span-2">
                    <Input
                      value={item.cfop}
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="off"
                      onChange={(e) => atualizarItem(item.key, { cfop: e.target.value })}
                    />
                  </Rotulo>
                  <Rotulo texto="NCM" className="sm:col-span-2">
                    <Input
                      value={item.ncm}
                      inputMode="numeric"
                      maxLength={20}
                      autoComplete="off"
                      onChange={(e) => atualizarItem(item.key, { ncm: e.target.value })}
                    />
                  </Rotulo>
                  <Rotulo texto="Unidade" className="sm:col-span-2">
                    <Input
                      value={item.unit}
                      maxLength={6}
                      autoComplete="off"
                      onChange={(e) => atualizarItem(item.key, { unit: e.target.value })}
                    />
                  </Rotulo>
                  <Rotulo texto="Quantidade" className="sm:col-span-2">
                    <MoneyInput
                      kind="quantidade"
                      value={item.qtd}
                      onValueChange={(v) => atualizarItem(item.key, { qtd: v })}
                    />
                  </Rotulo>
                  <Rotulo texto="Valor unitário (R$)" className="sm:col-span-2">
                    <MoneyInput
                      hideEcho
                      value={item.unitario}
                      onValueChange={(v) => atualizarItem(item.key, { unitario: v })}
                    />
                  </Rotulo>
                  <Rotulo texto="Valor do item (R$)" className="sm:col-span-2">
                    <MoneyInput
                      value={item.valor}
                      onValueChange={(v) => atualizarItem(item.key, { valor: v, valorEditado: true })}
                    />
                  </Rotulo>
                  {item.comCodigo && (
                    <Rotulo texto="Código no fornecedor (opcional)" className="col-span-2 sm:col-span-6">
                      <Input
                        value={item.code}
                        autoComplete="off"
                        onChange={(e) => atualizarItem(item.key, { code: e.target.value })}
                      />
                    </Rotulo>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!item.comCodigo && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => atualizarItem(item.key, { comCodigo: true })}
                    >
                      Informar o código do produto
                    </Button>
                  )}
                  {itens.length > 1 && (
                    <ConfirmDialog
                      gatilho={
                        <Button type="button" variant="ghost" size="sm">
                          Remover item
                        </Button>
                      }
                      titulo={`Remover o item ${n + 1}?`}
                      descricao="O que foi digitado neste item se perde."
                      rotuloConfirmar="Remover item"
                      aoConfirmar={() => {
                        setItens((l) => l.filter((x) => x.key !== item.key));
                        err.limparCampo("items");
                      }}
                    />
                  )}
                </div>
              </div>
            ))}
            {itens.length < MAXIMO_DE_ITENS && (
              <Button type="button" variant="outline" size="sm" onClick={() => setItens((l) => [...l, novoItem()])}>
                Adicionar item
              </Button>
            )}
          </div>
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Frete (R$)" id={err.idDe("freight")} error={err.erros.freight}>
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
        <Field label="Desconto (R$)" id={err.idDe("discount")} error={err.erros.discount}>
          {({ id, ...aria }) => (
            <MoneyInput
              id={id}
              {...aria}
              value={desconto}
              onValueChange={(v) => {
                setDesconto(v);
                err.limparCampo("discount");
              }}
            />
          )}
        </Field>
        <Field label="Outras despesas (R$)" id={err.idDe("other_expenses")} error={err.erros.other_expenses}>
          {({ id, ...aria }) => (
            <MoneyInput
              id={id}
              {...aria}
              value={outras}
              onValueChange={(v) => {
                setOutras(v);
                err.limparCampo("other_expenses");
              }}
            />
          )}
        </Field>
      </div>

      <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-sm text-texto">
        Total calculado: <strong>{reaisBr(total / 100)}</strong>{" "}
        <span className="text-texto-secundario">(itens {reaisBr(totalItens / 100)}, com frete, outras despesas e desconto)</span>
      </p>

      <Field
        label="Total impresso na nota (para conferir)"
        id={err.idDe("total_invoice")}
        error={err.erros.total_invoice}
        hint="Opcional. Se vier e não bater com o total calculado, o Tibé recusa."
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={totalImpresso}
            onValueChange={(v) => {
              setTotalImpresso(v);
              err.limparCampo("total_invoice");
            }}
          />
        )}
      </Field>

      <Field
        label="Parcelas (duplicatas)"
        id={err.idDe("installments")}
        error={err.erros.installments}
        hint="Opcional. Sem parcelas, a nota é lançada à vista ou com as parcelas que você escolher no Lançar."
      >
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3">
            {parcelas.map((p, n) => (
              <div key={p.key} className="space-y-2 rounded-lg border border-borda p-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Rotulo texto="Número (opcional)" className="col-span-2 sm:col-span-1">
                    <Input
                      value={p.number}
                      autoComplete="off"
                      onChange={(e) => atualizarParcela(p.key, { number: e.target.value })}
                    />
                  </Rotulo>
                  <Rotulo texto="Vencimento">
                    <Input
                      type="date"
                      value={p.vencimento}
                      onChange={(e) => atualizarParcela(p.key, { vencimento: e.target.value })}
                    />
                  </Rotulo>
                  <Rotulo texto="Valor (R$)">
                    <MoneyInput value={p.valor} onValueChange={(v) => atualizarParcela(p.key, { valor: v })} />
                  </Rotulo>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setParcelas((l) => l.filter((x) => x.key !== p.key));
                    err.limparCampo("installments");
                  }}
                >
                  Remover parcela {n + 1}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setParcelas((l) => [...l, { key: proximo(), number: "", vencimento: "", valor: "" }])}
            >
              Adicionar parcela
            </Button>
          </div>
        )}
      </Field>

      <section className="space-y-4 border-t border-borda pt-4">
        <div>
          <h3 className="text-sm font-semibold text-texto">Transporte e anotação</h3>
          <p className="text-sm text-texto-secundario">Tudo opcional. Pode deixar em branco.</p>
        </div>
        <Field label="Transportadora" id={err.idDe("carrier_name")} error={err.erros.carrier_name}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              value={transportadora}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => {
                setTransportadora(e.target.value);
                err.limparCampo("carrier_name");
              }}
            />
          )}
        </Field>
        <Field label="CNPJ ou CPF da transportadora" id={err.idDe("carrier_document")} error={err.erros.carrier_document}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              value={docTransportadora}
              inputMode="numeric"
              autoComplete="off"
              onChange={(e) => {
                setDocTransportadora(e.target.value);
                err.limparCampo("carrier_document");
              }}
            />
          )}
        </Field>
        <Field label="Frete por conta de" id={err.idDe("freight_payer")} error={err.erros.freight_payer}>
          {({ id, ...aria }) => (
            <Select
              value={fretePor === "" ? NENHUM : fretePor}
              onValueChange={(v) => {
                setFretePor(v === NENHUM ? "" : v);
                err.limparCampo("freight_payer");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NENHUM}>Não informar</SelectItem>
                {FRETES.map((f) => (
                  <SelectItem key={f} value={f}>
                    {ROTULO_DO_FRETE[f]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Anotação" id={err.idDe("notes")} error={err.erros.notes} hint="Uma anotação sua sobre esta nota. Até 2000 caracteres.">
          {({ id, ...aria }) => (
            <textarea
              id={id}
              {...aria}
              rows={3}
              maxLength={2000}
              className={CLASSE_TEXTAREA}
              value={anotacao}
              onChange={(e) => {
                setAnotacao(e.target.value);
                err.limparCampo("notes");
              }}
            />
          )}
        </Field>
      </section>
    </FormSheet>
  );
}
