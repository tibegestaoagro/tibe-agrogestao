"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPatch, apiPost, apiPut } from "@/lib/client-api";
import type { CentroView } from "@/lib/actions/emporio-centros-de-custo";
import { dadosDoNoDeSistema, nomeTravado } from "@/lib/emporio/nos-de-sistema";
import { ConfirmarDescarte } from "./confirmar-descarte";

/** Os nomes dos campos são os da API. A ordem é a visual, de cima para baixo. */
const ORDEM_NOVO = ["name", "description", "parent_id"] as const;
type CampoNovo = (typeof ORDEM_NOVO)[number];

/** Novo subcentro dentro de `pai`. O pai aparece como texto: quem o escolheu foi a linha da árvore. */
export function NovoSubcentroForm({ pai, caminhoDoPai }: { pai: CentroView; caminhoDoPai: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM_NOVO, `novo-${pai.id}`);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pedindo, setPedindo] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const sujo = name.trim() !== "" || description.trim() !== "";

  function zerar() {
    setName("");
    setDescription("");
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<CampoNovo, string>> = {};
    if (!name.trim()) novos.name = "Dê um nome ao subcentro.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPost("/api/v1/emporio/cost-centers", {
      name: name.trim(),
      description: description.trim() || null,
      parent_id: pai.id,
    });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Subcentro ${name.trim()} criado.`);
    setOpen(false);
    zerar();
    router.refresh();
  }

  return (
    <>
      <FormSheet
        trigger={
          <Button variant="outline" size="sm">
            Novo subcentro
          </Button>
        }
        title="Novo subcentro"
        description={`Ele entra no fim da lista de ${pai.name}. O código é gerado pelo sistema e não muda.`}
        open={open}
        onOpenChange={(o) => {
          if (!o && sujo) {
            setPedindo(true);
            return;
          }
          setOpen(o);
          if (!o) zerar();
        }}
        onSubmit={submit}
        submitLabel="Criar subcentro"
        pending={pending}
        error={err.global}
        focarCampoId={err.focarCampoId}
        tentativa={err.tentativa}
      >
        <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                err.limparCampo("name");
              }}
            />
          )}
        </Field>
        <Field label="Descrição" id={err.idDe("description")} error={err.erros.description}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={500}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                err.limparCampo("description");
              }}
            />
          )}
        </Field>
        <Field label="Fica dentro de" id={err.idDe("parent_id")} error={err.erros.parent_id}>
          {({ id, ...aria }) => (
            <p id={id} tabIndex={-1} {...aria} className="text-sm text-texto">
              {caminhoDoPai}
            </p>
          )}
        </Field>
      </FormSheet>
      <ConfirmarDescarte
        aberto={pedindo}
        aoContinuar={() => setPedindo(false)}
        aoDescartar={() => {
          setPedindo(false);
          setOpen(false);
          zerar();
        }}
      />
    </>
  );
}

const ORDEM_EDITAR = ["code_label", "name", "description"] as const;
type CampoEditar = (typeof ORDEM_EDITAR)[number];

/**
 * Editar código, nome e descrição. O número aparece e não se edita (INV-CC-02). O nome das raízes e
 * dos nós de sistema não se troca (`nomeTravado`): o campo fica travado, e só resta o botão de voltar
 * ao nome de fábrica quando o nó foi renomeado antes da trava.
 */
export function EditarCentroForm({ centro }: { centro: CentroView }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM_EDITAR, `editar-${centro.id}`);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pedindo, setPedindo] = useState(false);
  const [name, setName] = useState(centro.name);
  const [description, setDescription] = useState(centro.description ?? "");
  const [codeLabel, setCodeLabel] = useState(centro.code_label ?? "");
  const noDeSistema = dadosDoNoDeSistema(centro.system_key);
  const travado = nomeTravado(centro);
  const sujo = name !== centro.name || description !== (centro.description ?? "") || codeLabel !== (centro.code_label ?? "");

  function reiniciar() {
    setName(centro.name);
    setCodeLabel(centro.code_label ?? "");
    setDescription(centro.description ?? "");
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<CampoEditar, string>> = {};
    if (!name.trim()) novos.name = "Dê um nome ao centro.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPatch(`/api/v1/emporio/cost-centers/${centro.id}`, {
      name: name.trim(),
      description: description.trim() || null,
      code_label: codeLabel.trim() || null,
    });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Centro de custo atualizado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <FormSheet
        trigger={
          <Button variant="outline" size="sm">
            Editar
          </Button>
        }
        title="Editar centro de custo"
        description={`Número ${centro.code}: ele é do sistema e nunca muda.`}
        open={open}
        onOpenChange={(o) => {
          if (!o && sujo) {
            setPedindo(true);
            return;
          }
          setOpen(o);
          if (o) reiniciar();
          else err.limparTudo();
        }}
        onSubmit={submit}
        submitLabel="Salvar"
        pending={pending}
        error={err.global}
        focarCampoId={err.focarCampoId}
        tentativa={err.tentativa}
      >
        {noDeSistema && (
          <p className="rounded-md bg-primaria-suave px-3 py-2 text-sm text-primaria-tinta">
            Este centro é do sistema: ele recebe {noDeSistema.finalidade}. Por isso o nome dele não se troca. Para
            organizar em grupos, crie o grupo e mova este centro para dentro dele. O código e a descrição podem mudar.
          </p>
        )}
        {travado && !noDeSistema && (
          <p className="rounded-md bg-primaria-suave px-3 py-2 text-sm text-primaria-tinta">
            {travado} é a raiz da árvore, e o nome dela não se troca. O código e a descrição podem mudar.
          </p>
        )}
        <Field label="Código" id={err.idDe("code_label")} error={err.erros.code_label}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={20}
              value={codeLabel}
              onChange={(e) => {
                setCodeLabel(e.target.value);
                err.limparCampo("code_label");
              }}
            />
          )}
        </Field>
        <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={120}
              value={name}
              disabled={travado !== null}
              onChange={(e) => {
                setName(e.target.value);
                err.limparCampo("name");
              }}
            />
          )}
        </Field>
        {noDeSistema && name.trim() !== noDeSistema.nome_original && (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setName(noDeSistema.nome_original);
                err.limparCampo("name");
              }}
            >
              Voltar ao nome original ({noDeSistema.nome_original})
            </Button>
          </div>
        )}
        <Field label="Descrição" id={err.idDe("description")} error={err.erros.description}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={500}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                err.limparCampo("description");
              }}
            />
          )}
        </Field>
      </FormSheet>
      <ConfirmarDescarte
        aberto={pedindo}
        aoContinuar={() => setPedindo(false)}
        aoDescartar={() => {
          setPedindo(false);
          setOpen(false);
          reiniciar();
        }}
      />
    </>
  );
}

const ORDEM_MOVER = ["parent_id"] as const;

/**
 * Mover para outro centro. O seletor esconde o próprio nó e os descendentes (ciclo),
 * os nós de sistema (menos as raízes) e os inativos; o servidor repete essas regras.
 */
export function MoverCentroForm({
  centro,
  lugares,
}: {
  centro: CentroView;
  /** Já filtrados pela árvore: id e caminho de cada destino possível. */
  lugares: { id: string; caminho: string }[];
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM_MOVER, `mover-${centro.id}`);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pedindo, setPedindo] = useState(false);
  // Nasce vazio: o pai atual não está em `lugares`, e enviá-lo só mandaria o centro para o fim da própria lista.
  const [pai, setPai] = useState("");
  const sujo = pai !== "";

  async function submit() {
    if (!pai) {
      err.setGlobal(null);
      err.reprovar({ parent_id: "Escolha para onde mover." });
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPost(`/api/v1/emporio/cost-centers/${centro.id}/move`, { parent_id: pai });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`${centro.name} foi movido.`);
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <FormSheet
        trigger={
          <Button variant="outline" size="sm">
            Mover
          </Button>
        }
        title="Mover centro de custo"
        description={`${centro.name} vai com todos os subcentros dele e fica no fim da lista do novo destino.`}
        open={open}
        onOpenChange={(o) => {
          if (!o && sujo) {
            setPedindo(true);
            return;
          }
          setOpen(o);
          if (o) setPai("");
          else err.limparTudo();
        }}
        onSubmit={submit}
        submitLabel="Mover"
        pending={pending}
        error={err.global}
        focarCampoId={err.focarCampoId}
        tentativa={err.tentativa}
      >
        <Field label="Novo lugar" required id={err.idDe("parent_id")} error={err.erros.parent_id}>
          {({ id, ...aria }) => (
            <EscolhaComBusca
              id={id}
              ariaProps={aria}
              opcoes={lugares.map((l) => ({ id: l.id, rotulo: l.caminho }))}
              value={pai}
              onChange={(v) => {
                setPai(v);
                err.limparCampo("parent_id");
              }}
              textos={{
                vazio: "Escolha o centro de destino",
                busca: "Pesquisar o centro de destino",
                dica: "Código ou nome",
                lista: "Destinos",
                semResultado: "Nenhum destino com esse código ou nome.",
              }}
            />
          )}
        </Field>
      </FormSheet>
      <ConfirmarDescarte
        aberto={pedindo}
        aoContinuar={() => setPedindo(false)}
        aoDescartar={() => {
          setPedindo(false);
          setOpen(false);
          setPai("");
          err.limparTudo();
        }}
      />
    </>
  );
}

/** Inativar e reativar: não há campo, então é uma confirmação que nomeia a consequência. */
export function AtivarCentroBotao({ centro }: { centro: CentroView }) {
  const router = useRouter();
  const aviso = useAviso();
  const inativando = centro.active;

  async function confirmar() {
    const res = await apiPut(`/api/v1/emporio/cost-centers/${centro.id}/active`, { active: !inativando });
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso(inativando ? `${centro.name} foi inativado.` : `${centro.name} foi reativado.`);
    router.refresh();
  }

  return (
    <ConfirmDialog
      gatilho={
        <Button variant="outline" size="sm">
          {inativando ? "Inativar" : "Reativar"}
        </Button>
      }
      titulo={inativando ? `Inativar ${centro.name}?` : `Reativar ${centro.name}?`}
      descricao={
        inativando
          ? "Ele e os subcentros dele deixam de receber lançamentos novos. O histórico continua aparecendo."
          : "Só este centro volta a receber lançamentos. Os subcentros dele continuam inativos até serem reativados."
      }
      rotuloConfirmar={inativando ? "Inativar" : "Reativar"}
      destrutivo={inativando}
      aoConfirmar={confirmar}
    />
  );
}
