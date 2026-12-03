/**
 * Meu Empório, Entrega 4c-2 (encontro de contas, C80 a C82): regras puras, sem banco. O documento comparável casa
 * cliente e fornecedor, a divisão reparte o valor pelo vencimento mais antigo e a conferência garante que os dois
 * lados somam o mesmo valor.
 */

/** Só letras e dígitos, em maiúsculas (CPF com ou sem pontos, CNPJ alfanumérico). Vazio nunca casa: devolve nulo. */
export function documentoComparavel(v: string | null | undefined): string | null {
  if (typeof v !== "string") return null;
  const limpo = v.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return limpo ? limpo : null;
}

export type TituloParaDividir = { entry_id: string; open_cent: number; due_date: string | null; issued_on: string };
export type ParteDoTitulo = { entry_id: string; cent: number };

/**
 * C82: reparte `totalCent` pelo vencimento mais antigo primeiro (sem vencimento por último; empate pela emissão e
 * depois pelo id), sem passar do aberto de cada título. Devolve só quem recebe parte. Se o total passa do aberto de
 * todos, reparte o que cabe (a conferência dos lados é quem recusa).
 */
export function distribuirPeloVencimento(titulos: TituloParaDividir[], totalCent: number): ParteDoTitulo[] {
  const ordem = [...titulos].sort((a, b) => {
    if (a.due_date !== b.due_date) {
      if (a.due_date === null) return 1;
      if (b.due_date === null) return -1;
      return a.due_date < b.due_date ? -1 : 1;
    }
    if (a.issued_on !== b.issued_on) return a.issued_on < b.issued_on ? -1 : 1;
    return a.entry_id < b.entry_id ? -1 : a.entry_id > b.entry_id ? 1 : 0;
  });
  let falta = Math.max(0, Math.round(totalCent));
  const partes: ParteDoTitulo[] = [];
  for (const t of ordem) {
    if (falta <= 0) break;
    const cent = Math.min(falta, Math.max(0, t.open_cent));
    if (cent > 0) {
      partes.push({ entry_id: t.entry_id, cent });
      falta -= cent;
    }
  }
  return partes;
}

/**
 * C82: a parte de cada título é inteira e maior que zero, nenhum título se repete e os dois lados somam o mesmo valor,
 * maior que zero. Devolve a primeira recusa (com o campo) ou nulo.
 */
export function conferirLados(
  receber: ParteDoTitulo[],
  pagar: ParteDoTitulo[],
): { field: string; message: string } | null {
  const lados = [
    { lista: receber, field: "receivables", nome: "a receber" },
    { lista: pagar, field: "payables", nome: "a pagar" },
  ];
  for (const l of lados) {
    if (l.lista.length === 0) return { field: l.field, message: `Escolha ao menos um título ${l.nome}.` };
    const vistos = new Set<string>();
    for (const p of l.lista) {
      if (!Number.isInteger(p.cent) || p.cent <= 0) {
        return { field: l.field, message: `A parte de cada título ${l.nome} deve ser maior que zero.` };
      }
      if (vistos.has(p.entry_id)) return { field: l.field, message: `Um título ${l.nome} aparece mais de uma vez.` };
      vistos.add(p.entry_id);
    }
  }
  const soma = (l: ParteDoTitulo[]) => l.reduce((s, p) => s + p.cent, 0);
  if (soma(receber) !== soma(pagar)) {
    return { field: "receivables", message: "Os dois lados precisam somar o mesmo valor." };
  }
  return null;
}
