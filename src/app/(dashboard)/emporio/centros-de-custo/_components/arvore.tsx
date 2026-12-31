"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useAviso } from "@/components/ui/toast";
import { apiPut } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { CentroView } from "@/lib/actions/emporio-centros-de-custo";
import { rotuloDoCentro } from "@/lib/emporio/centros";
import { ArvoreFiltros, type Situacao } from "./arvore-filtros";
import { AtivarCentroBotao, EditarCentroForm, MoverCentroForm, NovoSubcentroForm } from "./centro-form";
import { dadosDoNoDeSistema, foiRenomeado, motivoSemSubcentroDoSistema } from "@/lib/emporio/nos-de-sistema";
import { ClassificacaoForm } from "./classificacao-form";
import { NovoCentroForm } from "./novo-centro-form";

/** A ordem local: para cada pai alterado, os ids dos filhos ATIVOS na ordem nova. */
type Estado = Record<string, string[]>;
type Historico = { passado: Estado[]; atual: Estado; futuro: Estado[] };

const VAZIO: Historico = { passado: [], atual: {}, futuro: [] };
const CHAVE_EXPANDIDOS = "emporio-centros-de-custo:expandidos";
const CHAVE_FILTRO = "emporio-centros-de-custo:filtro";
/** Acima disto a árvore passa de uma tela: os controles colam no topo e surge "Voltar ao topo". */
const LINHAS_DE_UMA_TELA = 12;

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * A árvore de centros de custo. A ordem entre irmãos muda só na memória (arrastar
 * ou Alt + seta) até "Salvar ordem"; sair antes descarta (RN-CC-125).
 */
export function Arvore({
  centros,
  podeEscrever,
  hoje,
  usuarioId,
}: {
  centros: CentroView[];
  podeEscrever: boolean;
  hoje: string;
  usuarioId: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());
  const [termo, setTermo] = useState("");
  const [situacao, setSituacao] = useState<Situacao>("ativos");
  const [lido, setLido] = useState(false);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [hist, setHist] = useState<Historico>(VAZIO);
  const [salvando, setSalvando] = useState(false);
  // C36: entre o sucesso de salvar a ordem e a chegada do dado novo a ordem local fica na tela e os controles travam.
  const [atualizando, iniciar] = useTransition();
  const ocupado = salvando || atualizando;
  const [avisoDaOrdem, setAvisoDaOrdem] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [focar, setFocar] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [trocaDeGrupo, setTrocaDeGrupo] = useState(false);

  // A barra só gruda no topo de `sm` para cima: no celular ela tem três fileiras de botões e cobriria o nó selecionado.
  const [telaLarga, setTelaLarga] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 640px)");
    const ler = () => setTelaLarga(m.matches);
    ler();
    m.addEventListener("change", ler);
    return () => m.removeEventListener("change", ler);
  }, []);

  // A expansão e o filtro valem na sessão e no F5 (sessionStorage), nunca entre sessões.
  // C34: a chave leva o usuário, para quem entra depois na mesma aba não herdar a pesquisa do outro.
  const chaveExpandidos = `${CHAVE_EXPANDIDOS}:${usuarioId}`;
  const chaveFiltro = `${CHAVE_FILTRO}:${usuarioId}`;
  useEffect(() => {
    try {
      const e = JSON.parse(sessionStorage.getItem(chaveExpandidos) ?? "[]");
      if (Array.isArray(e)) setExpandidos(new Set(e.filter((x): x is string => typeof x === "string")));
      const f = JSON.parse(sessionStorage.getItem(chaveFiltro) ?? "null");
      if (f && typeof f.termo === "string") setTermo(f.termo);
      if (f && (f.situacao === "ativos" || f.situacao === "inativos" || f.situacao === "todos")) setSituacao(f.situacao);
    } catch {
      // Armazenamento ilegível: começa do padrão.
    }
    setLido(true);
  }, [chaveExpandidos, chaveFiltro]);
  useEffect(() => {
    if (!lido) return;
    try {
      sessionStorage.setItem(chaveExpandidos, JSON.stringify([...expandidos]));
      sessionStorage.setItem(chaveFiltro, JSON.stringify({ termo, situacao }));
    } catch {
      // Armazenamento cheio ou bloqueado: a árvore segue, só não lembra.
    }
  }, [lido, expandidos, termo, situacao, chaveExpandidos, chaveFiltro]);

  // Dado novo do servidor (depois de salvar, de editar, de recarregar): a ordem local acaba.
  useEffect(() => {
    setHist(VAZIO);
  }, [centros]);

  useEffect(() => {
    if (!focar) return;
    document.querySelector<HTMLElement>(`[data-centro-nome="${focar}"]`)?.focus();
    setFocar(null);
  }, [focar, hist]);

  const porId = useMemo(() => new Map(centros.map((c) => [c.id, c])), [centros]);
  const filhosOriginais = useMemo(() => {
    const m = new Map<string | null, CentroView[]>();
    for (const c of centros) m.set(c.parent_id, [...(m.get(c.parent_id) ?? []), c]);
    return m;
  }, [centros]);

  function filhosDe(pai: string | null): CentroView[] {
    const base = filhosOriginais.get(pai) ?? [];
    const ordem = pai ? hist.atual[pai] : undefined;
    if (!ordem) return base;
    const doPai = new Map(base.map((c) => [c.id, c]));
    const ativos = ordem.map((id) => doPai.get(id)).filter((c): c is CentroView => !!c);
    return [...ativos, ...base.filter((c) => !ordem.includes(c.id))];
  }

  const consulta = semAcento(termo.trim());
  const casa = (c: CentroView) => {
    if (situacao === "ativos" && !c.active) return false;
    if (situacao === "inativos" && c.active) return false;
    return !consulta || String(c.code) === consulta || semAcento(`${c.code} ${c.code_label ?? ""} ${c.name}`).includes(consulta);
  };
  const visivel = (c: CentroView): boolean => casa(c) || (filhosOriginais.get(c.id) ?? []).some(visivel);

  const linhas: { c: CentroView; depth: number; aberto: boolean; temFilhos: boolean }[] = [];
  (function percorrer(pai: string | null, depth: number) {
    for (const c of filhosDe(pai)) {
      if (!visivel(c)) continue;
      const filhos = filhosDe(c.id).filter(visivel);
      // Com pesquisa, o caminho até o achado abre sozinho.
      const aberto = filhos.length > 0 && (!!consulta || expandidos.has(c.id));
      linhas.push({ c, depth, aberto, temFilhos: filhos.length > 0 });
      if (aberto) percorrer(c.id, depth + 1);
    }
  })(null, 0);

  const caminhoDe = (id: string): CentroView[] => {
    const nos: CentroView[] = [];
    let atual = porId.get(id);
    for (let i = 0; atual && i < 20; i += 1) {
      nos.unshift(atual);
      atual = atual.parent_id ? porId.get(atual.parent_id) : undefined;
    }
    return nos;
  };
  const caminhoDoSelecionado = selecionado ? caminhoDe(selecionado) : [];
  const ancestrais = new Set(caminhoDoSelecionado.slice(0, -1).map((c) => c.id));

  const longa = linhas.length > LINHAS_DE_UMA_TELA;
  const sujo = Object.keys(hist.atual).length > 0;
  const ordenarLiberado = podeEscrever && !ocupado && !consulta;

  function alternar(id: string) {
    setExpandidos((a) => {
      const n = new Set(a);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function mover(id: string, paraIndice: number) {
    const c = porId.get(id);
    if (!c?.parent_id || !c.active) return;
    const ids = filhosDe(c.parent_id)
      .filter((f) => f.active)
      .map((f) => f.id);
    const de = ids.indexOf(id);
    if (de < 0 || paraIndice < 0 || paraIndice >= ids.length || de === paraIndice) return;
    // A ordem pendente vale para UM grupo de irmãos: outro grupo só depois de salvar ou descartar.
    const pendente = Object.keys(hist.atual).find((p) => p !== c.parent_id);
    if (pendente) {
      setTrocaDeGrupo(true);
      return;
    }
    setTrocaDeGrupo(false);
    const nova = [...ids];
    nova.splice(de, 1);
    nova.splice(paraIndice, 0, id);
    setAvisoDaOrdem(null);
    setHist((h) => ({ passado: [...h.passado, h.atual], atual: { ...h.atual, [c.parent_id as string]: nova }, futuro: [] }));
    setAnuncio(`${c.name} foi para a posição ${paraIndice + 1} de ${ids.length}. A ordem ainda não foi salva.`);
  }

  function aoTeclar(e: React.KeyboardEvent, c: CentroView) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    if (!ordenarLiberado || !c.parent_id || !c.active) return;
    const ids = filhosDe(c.parent_id)
      .filter((f) => f.active)
      .map((f) => f.id);
    mover(c.id, ids.indexOf(c.id) + (e.key === "ArrowUp" ? -1 : 1));
    setFocar(c.id);
  }

  // C35: desfazer e refazer mudam o grupo pendente, então o aviso de troca de grupo deixa de valer.
  const desfazer = () => {
    setTrocaDeGrupo(false);
    setHist((h) =>
      h.passado.length === 0
        ? h
        : { passado: h.passado.slice(0, -1), atual: h.passado[h.passado.length - 1], futuro: [h.atual, ...h.futuro] },
    );
  };
  const refazer = () => {
    setTrocaDeGrupo(false);
    setHist((h) =>
      h.futuro.length === 0
        ? h
        : { passado: [...h.passado, h.atual], atual: h.futuro[0], futuro: h.futuro.slice(1) },
    );
  };

  async function salvarOrdem() {
    setTrocaDeGrupo(false); // todo caminho que salva fecha o aviso de troca de grupo
    setSalvando(true);
    setAvisoDaOrdem(null);
    const chave = crypto.randomUUID();
    let motivo: string | null = null;
    for (const [pai, ids] of Object.entries(hist.atual)) {
      try {
        const res = await apiPut("/api/v1/emporio/cost-centers/order", {
          parent_id: pai,
          ids,
          operation_key: `${chave}:${pai}`,
        });
        if (!res.ok) {
          motivo = res.message;
          break;
        }
      } catch {
        motivo = "Sem conexão com o servidor.";
        break;
      }
    }
    setSalvando(false);
    if (motivo) {
      // O estado oficial volta para a tela: o que o servidor guardou é o que vale.
      setHist(VAZIO);
      setAvisoDaOrdem(`A ordem não foi salva. ${motivo} A lista abaixo mostra a ordem oficial.`);
      router.refresh();
      return;
    }
    aviso.sucesso("Ordem salva.");
    // C36: quem zera a ordem local é o efeito de `centros`, quando o dado novo chega.
    iniciar(() => router.refresh());
  }

  function destinosDe(c: CentroView): { id: string; caminho: string }[] {
    const fora = new Set<string>([c.id]);
    const pilha = [c.id];
    while (pilha.length > 0) {
      for (const f of filhosOriginais.get(pilha.pop() as string) ?? []) {
        fora.add(f.id);
        pilha.push(f.id);
      }
    }
    return centros
      .filter((d) => d.type === c.type && d.active && !fora.has(d.id) && d.id !== c.parent_id && d.system_key === null && d.entries_count === 0)
      .map((d) => ({ id: d.id, caminho: caminhoDe(d.id).map((n) => rotuloDoCentro(n)).join(" > ") }));
  }

  function acoesDe(c: CentroView) {
    const destinos = destinosDe(c);
    const doSistema = c.parent_id === null || c.system_key !== null;
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-borda pt-2">
        <Button asChild variant="outline" size="sm">
          <Link href={`/emporio/centros-de-custo/${c.id}`}>Ver lançamentos</Link>
        </Button>
        {podeEscrever && (
          <>
            {c.active && c.system_key === null && c.entries_count === 0 && (
              <NovoSubcentroForm
                pai={c}
                caminhoDoPai={caminhoDe(c.id)
                  .map((n) => rotuloDoCentro(n))
                  .join(" > ")}
              />
            )}
            {c.system_key !== null && (
              <span className="text-xs text-texto-secundario">{motivoSemSubcentroDoSistema(c)}</span>
            )}
            {c.system_key === null && c.entries_count > 0 && c.is_leaf && (
              <span className="text-xs text-texto-secundario">
                Tem lançamentos: mova-os antes de criar subcentros dentro dele.
              </span>
            )}
            <EditarCentroForm centro={c} />
            {c.parent_id !== null && c.active && destinos.length > 0 && <MoverCentroForm centro={c} lugares={destinos} />}
            {c.is_leaf && c.type === "despesa" && c.parent_id !== null && <ClassificacaoForm centro={c} hoje={hoje} />}
            {!doSistema && <AtivarCentroBotao centro={c} />}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <span id="topo-da-arvore" />
      <ArvoreFiltros termo={termo} onTermo={setTermo} situacao={situacao} onSituacao={setSituacao} fixa={longa && telaLarga}>
        <Button type="button" variant="outline" size="sm" onClick={() => setExpandidos(new Set(centros.filter((c) => c.children_count > 0).map((c) => c.id)))}>
          Expandir tudo
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setExpandidos(new Set())}>
          Recolher tudo
        </Button>
        {podeEscrever && (
          <>
            <NovoCentroForm centros={centros} />
            <Button type="button" variant="outline" size="sm" onClick={desfazer} disabled={ocupado || hist.passado.length === 0}>
              Desfazer
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={refazer} disabled={ocupado || hist.futuro.length === 0}>
              Refazer
            </Button>
            <Button type="button" size="sm" onClick={() => void salvarOrdem()} disabled={ocupado || !sujo}>
              {ocupado ? "Salvando..." : "Salvar ordem"}
            </Button>
          </>
        )}
      </ArvoreFiltros>

      {podeEscrever && (
        <p className="text-xs text-texto-secundario">
          {consulta
            ? "Limpe a pesquisa para mudar a ordem."
            : sujo && !atualizando
              ? "A ordem mudou e ainda não foi salva. Sair desta tela sem salvar descarta a mudança."
              : "Arraste um item, ou use Alt + seta acima ou abaixo no item focado, para mudar a ordem entre irmãos."}
        </p>
      )}

      {trocaDeGrupo && (
        <div role="alert" className="space-y-2 rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">
          <p>Há uma ordem não salva em outro grupo. Salve ou descarte antes de reordenar este.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setTrocaDeGrupo(false);
                void salvarOrdem();
              }}
              disabled={ocupado}
            >
              Salvar ordem
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setTrocaDeGrupo(false);
                setHist(VAZIO);
              }}
            >
              Descartar ordem
            </Button>
          </div>
        </div>
      )}

      {avisoDaOrdem && (
        <p role="alert" className="rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
          {avisoDaOrdem}
        </p>
      )}

      {caminhoDoSelecionado.length > 0 && (
        <nav aria-label="Caminho do centro selecionado" className="text-sm text-texto-secundario">
          {caminhoDoSelecionado.map((n, i) => (
            <span key={n.id}>
              {i > 0 && <span aria-hidden="true"> › </span>}
              <span className={i === caminhoDoSelecionado.length - 1 ? "font-semibold text-texto" : "font-medium text-primaria-tinta"}>
                {n.name}
              </span>
            </span>
          ))}
        </nav>
      )}

      <p role="status" className="sr-only">
        {anuncio}
      </p>

      {linhas.length === 0 ? (
        <EmptyState titulo="Nenhum centro de custo encontrado">Mude a pesquisa ou a situação para ver outros.</EmptyState>
      ) : (
        <ul className="space-y-1">
          {linhas.map(({ c, depth, aberto, temFilhos }) => {
            const ordenavel = ordenarLiberado && c.parent_id !== null && c.active;
            const escolhido = selecionado === c.id;
            const dadosDoNo = dadosDoNoDeSistema(c.system_key);
            return (
              <li
                key={c.id}
                style={{ paddingLeft: depth * 20 }}
                draggable={ordenavel}
                onDragStart={(e) => {
                  if (!ordenavel) return;
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", c.id);
                  setArrastando(c.id);
                }}
                onDragEnd={() => setArrastando(null)}
                onDragOver={(e) => {
                  const origem = arrastando ? porId.get(arrastando) : null;
                  if (ordenavel && origem && origem.parent_id === c.parent_id) e.preventDefault();
                }}
                onDrop={(e) => {
                  const origem = arrastando ? porId.get(arrastando) : null;
                  setArrastando(null);
                  if (!ordenavel || !origem || origem.parent_id !== c.parent_id) return;
                  e.preventDefault();
                  const ids = filhosDe(c.parent_id)
                    .filter((f) => f.active)
                    .map((f) => f.id);
                  mover(origem.id, ids.indexOf(c.id));
                }}
              >
                <div
                  className={cn(
                    "rounded-lg border px-2 py-1",
                    escolhido
                      ? "border-primaria-tinta bg-superficie"
                      : ancestrais.has(c.id)
                        ? "border-primaria-tinta/40 bg-primaria-suave"
                        : "border-borda bg-superficie",
                    arrastando === c.id && "opacity-60",
                  )}
                >
                  <div className="flex items-start gap-2">
                    {temFilhos ? (
                      <button
                        type="button"
                        aria-expanded={aberto}
                        aria-label={`${aberto ? "Recolher" : "Expandir"} ${c.name}`}
                        onClick={() => alternar(c.id)}
                        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-texto-secundario hover:bg-superficie-afundada focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta sm:min-h-8 sm:min-w-8"
                      >
                        {aberto ? "▾" : "▸"}
                      </button>
                    ) : (
                      <span aria-hidden="true" className="inline-block w-11 shrink-0 sm:w-8" />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
                    <button
                      type="button"
                      data-centro-nome={c.id}
                      aria-pressed={escolhido}
                      onClick={() => setSelecionado(escolhido ? null : c.id)}
                      onKeyDown={(e) => aoTeclar(e, c)}
                      className={cn(
                        "flex min-h-11 min-w-0 flex-1 items-baseline gap-2 rounded-md px-1 text-left sm:basis-48 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta sm:min-h-8",
                        !c.active && "text-texto-secundario",
                      )}
                    >
                      <span className="tabular-nums text-sm text-texto-secundario">{c.code}</span>
                      {c.code_label && <span className="tabular-nums text-sm text-texto-secundario">{c.code_label}</span>}
                      <span className={cn("break-words", c.parent_id === null ? "font-semibold" : "font-medium", c.active && "text-texto")}>
                        {c.name}
                      </span>
                    </button>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pb-1 empty:hidden sm:p-0">
                    {c.children_count > 0 && (
                      <span className="text-xs text-texto-secundario">
                        {c.children_count} {c.children_count === 1 ? "subcentro" : "subcentros"}
                      </span>
                    )}
                    {!c.active && <Badge variant="gray">Inativo</Badge>}
                    {c.system_key !== null && <Badge variant="blue">Do sistema</Badge>}
                    {c.entries_count > 0 && (
                      <span className="text-xs text-texto-secundario">
                        {c.entries_count} {c.entries_count === 1 ? "lançamento" : "lançamentos"}
                      </span>
                    )}
                    </div>
                    </div>
                    {ordenavel && (
                      <span aria-hidden="true" title="Arraste para mudar a ordem" className="shrink-0 cursor-grab select-none self-center px-1 text-texto-discreto">
                        ⋮⋮
                      </span>
                    )}
                  </div>
                  {dadosDoNo && (
                    <p className="px-1 pb-1 text-xs text-texto-secundario">
                      {foiRenomeado(c) && `Nome original: ${dadosDoNo.nome_original}. `}
                      {`O sistema lança aqui: ${dadosDoNo.finalidade}.`}
                    </p>
                  )}
                  {escolhido && acoesDe(c)}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {longa && (
        <Button
          type="button"
          size="sm"
          className="fixed bottom-4 right-4 z-10 shadow-lg"
          onClick={() => document.getElementById("topo-da-arvore")?.scrollIntoView({ behavior: "auto", block: "start" })}
        >
          Voltar ao topo
        </Button>
      )}
    </div>
  );
}
