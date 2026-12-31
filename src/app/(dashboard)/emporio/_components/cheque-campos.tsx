"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { CPF_DO_EMITENTE_INVALIDO, documentoDoEmitente } from "@/lib/emporio/cheque";

/** Os dados de um cheque como a pessoa digita: tudo texto, tudo opcional (Q413). Os nomes são os da API. */
export type ChequeDigitado = {
  number: string;
  bank: string;
  agency: string;
  account: string;
  holder_name: string;
  holder_document: string;
  good_for: string;
  notes: string;
};

export const chequeVazio = (): ChequeDigitado => ({
  number: "",
  bank: "",
  agency: "",
  account: "",
  holder_name: "",
  holder_document: "",
  good_for: "",
  notes: "",
});

/**
 * Máscara de CPF ou CNPJ do emitente enquanto digita. O servidor guarda só os dígitos (11 ou 14) e confere o
 * dígito verificador; aqui só se ajuda a leitura. Até 11 dígitos é CPF, de 12 a 14 é CNPJ.
 */
export function mascararDocumentoDoEmitente(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d)/, ".$1-$2");
  }
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

/** Q677: preenchido e inválido. Vazio continua aceito. */
export function documentoRecusado(documento: string): boolean {
  return documento.trim() !== "" && documentoDoEmitente(documento) === null;
}

/** O `check` da linha de recebimento: só o que foi preenchido (o resto o servidor trata como "A completar"). */
export function chequeParaApi(c: ChequeDigitado): Record<string, string> {
  const corpo: Record<string, string> = {};
  for (const [campo, valor] of Object.entries(c)) {
    if (valor.trim()) corpo[campo] = valor.trim();
  }
  return corpo;
}

/**
 * Os campos do cheque do fiado, todos opcionais. A recusa do servidor dos dados do cheque cai no campo `check` do
 * painel: o `<Field>` que envolve este bloco entrega o `id` e o `aria` dele, que vão para o PRIMEIRO campo (o foco
 * do erro cai ali). Sem `<Field>` em volta, nada muda.
 */
export function CamposDoCheque({
  idBase,
  valor,
  aoMudar,
  id,
  aria,
  forcarAvisoDoDocumento,
}: {
  /** Distingue os blocos quando há mais de um cheque no mesmo painel. */
  idBase: string;
  valor: ChequeDigitado;
  aoMudar: (campo: keyof ChequeDigitado, novo: string) => void;
  /** O `id` do `<Field>` que envolve o bloco: vai para o primeiro campo. */
  id?: string;
  /** Os atributos de acessibilidade do `<Field>` (`aria-invalid`, `aria-describedby`): vão para o primeiro campo. */
  aria?: Record<string, unknown>;
  /** Q677: o envio reprovado mostra o aviso do CPF mesmo sem o campo ter perdido o foco. */
  forcarAvisoDoDocumento?: boolean;
}) {
  // Q664: o aviso do CPF ou CNPJ aparece ao sair do campo e some ao digitar.
  const [saiuDoDocumento, setSaiuDoDocumento] = useState(false);
  const documentoInvalido =
    (saiuDoDocumento || forcarAvisoDoDocumento === true) && documentoRecusado(valor.holder_document);
  const campo = (
    chave: keyof ChequeDigitado,
    rotulo: string,
    extra: { type?: string; inputMode?: "numeric"; mascara?: (v: string) => string; larga?: boolean; maxLength?: number } = {},
  ) => {
    const primeiro = chave === "number";
    const idDoCampo = primeiro && id ? id : `${idBase}-${chave}`;
    const ehDocumento = chave === "holder_document";
    const invalido = ehDocumento && documentoInvalido;
    return (
    <div className={extra.larga ? "space-y-1 sm:col-span-2" : "space-y-1"}>
      <label htmlFor={idDoCampo} className="text-xs text-texto-secundario">
        {rotulo}
      </label>
      <Input
        id={idDoCampo}
        {...(primeiro ? aria : {})}
        type={extra.type}
        inputMode={extra.inputMode}
        autoComplete="off"
        maxLength={extra.maxLength}
        value={valor[chave]}
        {...(invalido ? { "aria-invalid": true } : {})}
        onBlur={ehDocumento ? () => setSaiuDoDocumento(true) : undefined}
        onChange={(e) => {
          if (ehDocumento) setSaiuDoDocumento(false);
          aoMudar(chave, extra.mascara ? extra.mascara(e.target.value) : e.target.value);
        }}
      />
      {invalido && (
        <p role="alert" className="text-sm text-perigo-tinta">
          {CPF_DO_EMITENTE_INVALIDO}
        </p>
      )}
    </div>
    );
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <p className="text-xs text-texto-secundario sm:col-span-2">
        Tudo é opcional agora: o cheque que entrar sem algum destes dados fica como A completar na carteira e só
        deposita depois de completo.
      </p>
      {campo("number", "Número do cheque", { inputMode: "numeric" })}
      {campo("bank", "Banco")}
      {campo("agency", "Agência")}
      {campo("account", "Conta")}
      {campo("holder_name", "Em nome de (emitente)", { larga: true })}
      {campo("holder_document", "CPF ou CNPJ do emitente", { inputMode: "numeric", mascara: mascararDocumentoDoEmitente, larga: true })}
      {campo("good_for", "Bom para (data)", { type: "date", larga: true })}
      {campo("notes", "Observação", { larga: true, maxLength: 500 })}
    </div>
  );
}
