"use client";

import { useState } from "react";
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
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPost, apiPatch } from "@/lib/client-api";
import { lerOpcional, paraCampo } from "./formato";
import { mascararCep, mascararDocumento } from "@/components/contatos/campos-do-cadastro";
import { UFS } from "@/lib/contatos/cadastro";
import { avisoDoCep, focarNumero, useBuscaCep } from "@/components/contatos/use-busca-cep";

export type LojaParaForm = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  document: string | null;
  state_registration?: string | null;
  phone: string | null;
  whatsapp: string | null;
  state: string | null;
  zip: string | null;
  responsible_user_id: string | null;
  allow_negative_stock: boolean;
  handover_confirmation_required: boolean;
  max_discount_pct: number | null;
  default_expense_pct: number | null;
  default_profit_pct: number | null;
  area_m2: number | null;
  employees_count: number | null;
  company_id?: string | null;
};

export type UsuarioParaForm = { id: string; name: string };

/** Ordem VISUAL, com o nome que a API usa. */
const ORDEM = [
  "name",
  "company_id",
  "document",
  "state_registration",
  "address",
  "city",
  "state",
  "zip",
  "phone",
  "whatsapp",
  "responsible_user_id",
  "default_expense_pct",
  "default_profit_pct",
  "max_discount_pct",
  "area_m2",
  "employees_count",
  "allow_negative_stock",
  "handover_confirmation_required",
] as const;
type Campo = (typeof ORDEM)[number];

const NINGUEM = "__ninguem__";
const SEM_UF = "__sem_uf__";

/** Criar (sem `loja`) e editar (com `loja`) no mesmo painel. */
export function EstabelecimentoForm({
  loja,
  usuarios,
  podeLiberarNegativo = true,
  somenteMedidas = false,
  empresas = [],
}: {
  loja?: LojaParaForm;
  /** Empresas ativas da conta. O campo "Empresa" só aparece com mais de uma, e só para quem pode (a conta). */
  empresas?: { id: string; name: string }[];
  usuarios: UsuarioParaForm[];
  /** O Financeiro edita só a área e os funcionários da loja: o resto fica travado e não é enviado. */
  somenteMedidas?: boolean;
  /** Liberar o estoque negativo é da conta (Dono e Gerente geral): o Gestor edita a loja sem esse campo. */
  podeLiberarNegativo?: boolean;
}) {
  const router = useRouter();
  const editando = !!loja;
  const err = useErrosDeFormulario(ORDEM, editando ? `loja-${loja.id}` : "loja-nova");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  // Trocar a empresa de uma loja é da conta (o Gestor edita a loja, mas não muda a empresa).
  const escolheEmpresa = empresas.length > 1 && !somenteMedidas && (!editando || podeLiberarNegativo);
  const [empresaId, setEmpresaId] = useState(loja?.company_id ?? "");
  const [name, setName] = useState(loja?.name ?? "");
  const [address, setAddress] = useState(loja?.address ?? "");
  const [city, setCity] = useState(loja?.city ?? "");
  const [document, setDocument] = useState(mascararDocumento(loja?.document ?? "", "pj"));
  const [stateRegistration, setStateRegistration] = useState(loja?.state_registration ?? "");
  const [phone, setPhone] = useState(loja?.phone ?? "");
  const [whatsapp, setWhatsapp] = useState(loja?.whatsapp ?? "");
  const [uf, setUf] = useState(loja?.state ?? "");
  const [zip, setZip] = useState(mascararCep(loja?.zip ?? ""));
  const [responsavel, setResponsavel] = useState(loja?.responsible_user_id ?? NINGUEM);
  const [despesa, setDespesa] = useState(paraCampo(loja?.default_expense_pct));
  const [lucro, setLucro] = useState(paraCampo(loja?.default_profit_pct));
  const [desconto, setDesconto] = useState(paraCampo(loja?.max_discount_pct));
  const [negativo, setNegativo] = useState(loja?.allow_negative_stock ?? false);
  const [pedeConfirmacao, setPedeConfirmacao] = useState(loja?.handover_confirmation_required ?? false);
  const [area, setArea] = useState(paraCampo(loja?.area_m2));
  const [funcionarios, setFuncionarios] = useState(paraCampo(loja?.employees_count));

  // Q340: a loja não tem Bairro nem Número separados: a rua só entra se o Endereço estiver
  // vazio, Cidade e UF vêm do CEP, e o foco vai ao Endereço, onde a pessoa acrescenta o número.
  const cep = useBuscaCep((e) => {
    if (e.street && !address.trim()) setAddress(e.street);
    if (e.city) setCity(e.city);
    if (e.state && UFS.includes(e.state)) setUf(e.state);
    focarNumero(err.idDe("address"), err.idDe("zip"));
  });

  function reiniciar() {
    setArea(paraCampo(loja?.area_m2));
    setFuncionarios(paraCampo(loja?.employees_count));
    setName(loja?.name ?? "");
    setEmpresaId(loja?.company_id ?? "");
    setAddress(loja?.address ?? "");
    setCity(loja?.city ?? "");
    setDocument(mascararDocumento(loja?.document ?? "", "pj"));
    setStateRegistration(loja?.state_registration ?? "");
    setPhone(loja?.phone ?? "");
    setWhatsapp(loja?.whatsapp ?? "");
    setUf(loja?.state ?? "");
    setZip(mascararCep(loja?.zip ?? ""));
    setResponsavel(loja?.responsible_user_id ?? NINGUEM);
    setDespesa(paraCampo(loja?.default_expense_pct));
    setLucro(paraCampo(loja?.default_profit_pct));
    setDesconto(paraCampo(loja?.max_discount_pct));
    setNegativo(loja?.allow_negative_stock ?? false);
    setPedeConfirmacao(loja?.handover_confirmation_required ?? false);
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!name.trim()) novos.name = "Informe o nome da loja.";
    if (escolheEmpresa && !empresaId) novos.company_id = "Escolha a empresa.";
    const d = lerOpcional(despesa);
    const l = lerOpcional(lucro);
    const m = lerOpcional(desconto);
    const ar = lerOpcional(area);
    if (ar === "invalido" || (ar !== null && ar < 0)) novos.area_m2 = "Informe a área em m², de 0 a 999.999,99.";
    if (d === "invalido") novos.default_expense_pct = "Não consegui ler esse número.";
    if (l === "invalido") novos.default_profit_pct = "Não consegui ler esse número.";
    if (m === "invalido") novos.max_discount_pct = "Não consegui ler esse número.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const medidas = {
      area_m2: ar === null ? null : Math.round((ar as number) * 100) / 100,
      employees_count: funcionarios === "" ? null : Number(funcionarios),
    };
    // O Financeiro só edita as duas medidas: a action recusa o patch que traga qualquer outro campo.
    const corpo = somenteMedidas ? medidas : {
      ...medidas,
      name: name.trim(),
      ...(escolheEmpresa ? { company_id: empresaId } : {}),
      address: address.trim() || null,
      city: city.trim() || null,
      document: document.trim() || null,
      state_registration: stateRegistration.trim() || null,
      phone: phone.trim() || null,
      whatsapp: whatsapp.trim() || null,
      state: uf || null,
      zip: zip.trim() || null,
      responsible_user_id: responsavel === NINGUEM ? null : responsavel,
      handover_confirmation_required: pedeConfirmacao,
      default_expense_pct: d as number | null,
      default_profit_pct: l as number | null,
      max_discount_pct: m as number | null,
      ...(podeLiberarNegativo ? { allow_negative_stock: negativo } : {}),
    };
    const res = editando
      ? await apiPatch(`/api/v1/emporio/establishments/${loja.id}`, corpo)
      : await apiPost("/api/v1/emporio/establishments", corpo);
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    if (!editando) reiniciar();
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        editando ? (
          <Button variant="outline" size="sm">
            Editar
          </Button>
        ) : (
          <Button>Nova loja</Button>
        )
      }
      title={editando ? "Editar loja" : "Nova loja"}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reiniciar();
      }}
      onSubmit={submit}
      submitLabel={editando ? "Salvar" : "Cadastrar"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <fieldset disabled={somenteMedidas} className="m-0 min-w-0 space-y-4 border-0 p-0">
      <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              err.limparCampo("name");
            }}
          />
        )}
      </Field>

      {escolheEmpresa && (
        <Field
          label="Empresa"
          required
          id={err.idDe("company_id")}
          error={err.erros.company_id}
          hint="A empresa dona desta loja. O dinheiro só anda entre lojas e contas da mesma empresa."
        >
          {({ id, ...aria }) => (
            <Select
              value={empresaId}
              onValueChange={(v) => {
                setEmpresaId(v);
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
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      <Field
        label="CNPJ"
        hint="Sai no cabeçalho do papel da venda."
        id={err.idDe("document")}
        error={err.erros.document}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            autoComplete="off"
            value={document}
            onChange={(e) => {
              setDocument(mascararDocumento(e.target.value, "pj"));
              err.limparCampo("document");
            }}
          />
        )}
      </Field>

      <Field
        label="Inscrição estadual"
        hint="Opcional. Sai no cabeçalho do papel, ao lado do CNPJ."
        id={err.idDe("state_registration")}
        error={err.erros.state_registration}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            autoComplete="off"
            maxLength={30}
            value={stateRegistration}
            onChange={(e) => {
              setStateRegistration(e.target.value);
              err.limparCampo("state_registration");
            }}
          />
        )}
      </Field>

      <Field label="Endereço" id={err.idDe("address")} error={err.erros.address}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              err.limparCampo("address");
            }}
          />
        )}
      </Field>

      <Field label="Cidade" id={err.idDe("city")} error={err.erros.city}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              err.limparCampo("city");
            }}
          />
        )}
      </Field>

      <Field label="UF" id={err.idDe("state")} error={err.erros.state}>
        {({ id, ...aria }) => (
          <Select
            value={uf || SEM_UF}
            onValueChange={(v) => {
              setUf(v === SEM_UF ? "" : v);
              err.limparCampo("state");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_UF}>Não informar</SelectItem>
              {UFS.map((u) => (
                <SelectItem key={u} value={u}>
                  {u}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="CEP" id={err.idDe("zip")} error={err.erros.zip} hint={avisoDoCep(cep)}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            inputMode="numeric"
            autoComplete="off"
            value={zip}
            onChange={(e) => {
              const novo = mascararCep(e.target.value);
              setZip(novo);
              err.limparCampo("zip");
              void cep.aoMudarCep(novo);
            }}
          />
        )}
      </Field>

      <Field label="Telefone" id={err.idDe("phone")} error={err.erros.phone}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            inputMode="tel"
            autoComplete="off"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              err.limparCampo("phone");
            }}
          />
        )}
      </Field>

      <Field label="WhatsApp" id={err.idDe("whatsapp")} error={err.erros.whatsapp}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            inputMode="tel"
            autoComplete="off"
            value={whatsapp}
            onChange={(e) => {
              setWhatsapp(e.target.value);
              err.limparCampo("whatsapp");
            }}
          />
        )}
      </Field>

      <Field label="Responsável" id={err.idDe("responsible_user_id")} error={err.erros.responsible_user_id}>
        {({ id, ...aria }) => (
          <Select
            value={responsavel}
            onValueChange={(v) => {
              setResponsavel(v);
              err.limparCampo("responsible_user_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NINGUEM}>Sem responsável</SelectItem>
              {usuarios.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label="Despesas padrão (%)"
        hint="Percentual de despesas sobre o custo, usado no preço sugerido desta loja."
        id={err.idDe("default_expense_pct")}
        error={err.erros.default_expense_pct}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="%"
            value={despesa}
            onValueChange={(v) => {
              setDespesa(v);
              err.limparCampo("default_expense_pct");
            }}
          />
        )}
      </Field>

      <Field
        label="Lucro padrão (%)"
        id={err.idDe("default_profit_pct")}
        error={err.erros.default_profit_pct}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="%"
            value={lucro}
            onValueChange={(v) => {
              setLucro(v);
              err.limparCampo("default_profit_pct");
            }}
          />
        )}
      </Field>

      <Field
        label="Desconto máximo (%)"
        hint="De 0 a 100. Em branco, sem limite definido."
        id={err.idDe("max_discount_pct")}
        error={err.erros.max_discount_pct}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="%"
            value={desconto}
            onValueChange={(v) => {
              setDesconto(v);
              err.limparCampo("max_discount_pct");
            }}
          />
        )}
      </Field>
      </fieldset>

      <Field
        label="Área (m²)"
        hint="Usados no rateio automático das despesas fixas."
        id={err.idDe("area_m2")}
        error={err.erros.area_m2}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="m²"
            value={area}
            onValueChange={(v) => {
              setArea(v);
              err.limparCampo("area_m2");
            }}
          />
        )}
      </Field>

      <Field
        label="Funcionários"
        hint="Usados no rateio automático das despesas fixas."
        id={err.idDe("employees_count")}
        error={err.erros.employees_count}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            inputMode="numeric"
            autoComplete="off"
            value={funcionarios}
            onChange={(e) => {
              setFuncionarios(e.target.value.replace(/\D/g, ""));
              err.limparCampo("employees_count");
            }}
          />
        )}
      </Field>

      {podeLiberarNegativo && (
        <Field label="Estoque" id={err.idDe("allow_negative_stock")} error={err.erros.allow_negative_stock}>
          {({ id, ...aria }) => (
            <label className="flex items-center gap-2 text-sm text-texto-secundario">
              <input
                id={id}
                {...aria}
                type="checkbox"
                checked={negativo}
                onChange={(e) => {
                  setNegativo(e.target.checked);
                  err.limparCampo("allow_negative_stock");
                }}
                className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
              />
              Permitir vender com estoque negativo
            </label>
          )}
        </Field>
      )}

      {/* Q695: muda quem gere a loja, e o painel completo só abre para essa pessoa. */}
      {!somenteMedidas && (
        <Field
          label="Sangria e malote"
          hint="Desligado, a sangria e o malote entram na hora com a gerência ou na conta. Ligado, ficam aguardando até alguém confirmar o valor recebido."
          id={err.idDe("handover_confirmation_required")}
          error={err.erros.handover_confirmation_required}
        >
          {({ id, ...aria }) => (
            <label className="flex items-center gap-2 text-sm text-texto-secundario">
              <input
                id={id}
                {...aria}
                type="checkbox"
                checked={pedeConfirmacao}
                onChange={(e) => {
                  setPedeConfirmacao(e.target.checked);
                  err.limparCampo("handover_confirmation_required");
                }}
                className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
              />
              Pedir confirmação de quem recebe o dinheiro
            </label>
          )}
        </Field>
      )}
    </FormSheet>
  );
}
