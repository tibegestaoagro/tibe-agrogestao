"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Aviso de resultado de uma ação. Só o `sucesso` some sozinho: `erro` e
 * `atencao` esperam ser lidos (Q623). Só o `erro` interrompe o leitor de tela.
 */

type TipoDeAviso = "sucesso" | "erro" | "atencao";

type Aviso = {
  id: number;
  tipo: TipoDeAviso;
  texto: string;
};

type ContextoDeAviso = {
  sucesso: (texto: string) => void;
  erro: (texto: string) => void;
  /** Foi feito, mas pede conferência. */
  atencao: (texto: string) => void;
};

const Contexto = createContext<ContextoDeAviso | null>(null);

const DURACAO_SUCESSO_MS = 4000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const proximoId = useRef(1);

  const fechar = useCallback((id: number) => {
    setAvisos((atuais) => atuais.filter((a) => a.id !== id));
  }, []);

  const mostrar = useCallback(
    (tipo: TipoDeAviso, texto: string) => {
      const id = proximoId.current++;
      setAvisos((atuais) => [...atuais, { id, tipo, texto }]);
      if (tipo === "sucesso") {
        setTimeout(() => fechar(id), DURACAO_SUCESSO_MS);
      }
    },
    [fechar],
  );

  const valor = useMemo<ContextoDeAviso>(
    () => ({
      sucesso: (texto: string) => mostrar("sucesso", texto),
      erro: (texto: string) => mostrar("erro", texto),
      atencao: (texto: string) => mostrar("atencao", texto),
    }),
    [mostrar],
  );

  return (
    <Contexto.Provider value={valor}>
      {children}
      <AvisosNaTela avisos={avisos} aoFechar={fechar} />
    </Contexto.Provider>
  );
}

function AvisosNaTela({
  avisos,
  aoFechar,
}: {
  avisos: Aviso[];
  aoFechar: (id: number) => void;
}) {
  return (
    <>
      {/* Ficam sempre no DOM: região criada junto com o conteúdo não é
          anunciada por parte dos leitores de tela. */}
      <div aria-live="polite" aria-atomic="false" className="sr-only">
        {avisos.filter((a) => a.tipo !== "erro").map((a) => (
          <p key={a.id}>{a.texto}</p>
        ))}
      </div>
      <div aria-live="assertive" aria-atomic="false" className="sr-only">
        {avisos.filter((a) => a.tipo === "erro").map((a) => (
          <p key={a.id}>{a.texto}</p>
        ))}
      </div>

      {/* Embaixo no celular: no topo, teclado e barra do navegador disputam
          o espaço. `pointer-events-none` deixa o toque passar para a tela. */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:inset-x-auto sm:right-0 sm:top-0 sm:bottom-auto sm:items-end"
        style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
      >
        {avisos.map((aviso) => (
          <AvisoUnico key={aviso.id} aviso={aviso} aoFechar={aoFechar} />
        ))}
      </div>
    </>
  );
}

/** O fechar da `atencao` é `/80`: em `/60` o ícone fica abaixo de 3:1. */
const ESTILO = {
  sucesso: {
    Icone: Check,
    papel: "status",
    caixa: "border-primaria/30 bg-superficie text-texto-marca",
    selo: "bg-primaria/15 text-primaria-tinta",
    fechar: "text-texto-marca/50 hover:text-texto-marca",
  },
  erro: {
    Icone: TriangleAlert,
    papel: "alert",
    caixa: "border-perigo bg-superficie text-perigo-tinta",
    selo: "bg-perigo-suave text-perigo-tinta",
    fechar: "text-perigo-tinta/60 hover:text-perigo-tinta",
  },
  atencao: {
    Icone: TriangleAlert,
    papel: "status",
    caixa: "border-atencao-tinta bg-superficie text-atencao-tinta",
    selo: "bg-atencao-suave text-atencao-tinta",
    fechar: "text-atencao-tinta/80 hover:text-atencao-tinta",
  },
} as const;

function AvisoUnico({ aviso, aoFechar }: { aviso: Aviso; aoFechar: (id: number) => void }) {
  const [entrou, setEntrou] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setEntrou(true));
    return () => cancelAnimationFrame(t);
  }, []);

  const { Icone, papel, caixa, selo, fechar } = ESTILO[aviso.tipo];

  return (
    <div
      role={papel}
      className={cn(
        "pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border p-3 shadow-lg",
        "transition-all duration-200 ease-out motion-reduce:transition-none",
        entrou ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
        caixa,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", selo)}
      >
        <Icone className="h-4 w-4" />
      </span>

      <p className="flex-1 pt-0.5 text-sm leading-snug">{aviso.texto}</p>

      <button
        type="button"
        onClick={() => aoFechar(aviso.id)}
        aria-label="Fechar aviso"
        className={cn(
          // Alvo de toque de 44px, com o ícone menor dentro.
          "-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria",
          fechar,
        )}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/** Lança fora do provider: aviso que não aparece não pode passar calado. */
export function useAviso(): ContextoDeAviso {
  const ctx = useContext(Contexto);
  if (!ctx) {
    throw new Error("useAviso precisa estar dentro de <ToastProvider>.");
  }
  return ctx;
}
