/**
 * Regras puras da tela do Vender (desenho §5.7, onda 3 da UX do Empório). Sem React e sem servidor, para a suíte `test:m132` provar sem navegador.
 *
 * O fuso importa: o turno do caixa pode abrir antes da meia-noite. Comparar o dia pela
 * máquina (ou por UTC) mostraria "só a hora" para um turno de ontem, então tudo aqui
 * formata em America/Sao_Paulo.
 */
export type FaixaDoCaixa = { tom: "aberto" | "fechado"; texto: string };

const FUSO = "America/Sao_Paulo";

function dataEHoraEmSp(d: Date): { dia: string; mes: string; ano: string; hora: string } {
  const f = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const m: Record<string, string> = {};
  for (const p of f.formatToParts(d)) m[p.type] = p.value;
  return { dia: m.day, mes: m.month, ano: m.year, hora: `${m.hour}:${m.minute}` };
}

export function faixaDoCaixa(a: {
  escolhido: { nome: string; aberto_em: string } | null;
  abertos: number;
  lojaNome: string;
  agora: Date;
}): FaixaDoCaixa {
  if (a.abertos === 0) {
    return { tom: "fechado", texto: "Dá para montar a venda; para fechar, abra o caixa" };
  }
  const sep = " · ";
  if (a.escolhido) {
    const aberto = dataEHoraEmSp(new Date(a.escolhido.aberto_em));
    const hoje = dataEHoraEmSp(a.agora);
    const mesmoDia = aberto.dia === hoje.dia && aberto.mes === hoje.mes && aberto.ano === hoje.ano;
    const quando = mesmoDia ? aberto.hora : `${aberto.dia}/${aberto.mes}, ${aberto.hora}`;
    return { tom: "aberto", texto: `${a.escolhido.nome} aberto desde ${quando}${sep}${a.lojaNome}` };
  }
  const n = a.abertos === 1 ? "1 caixa aberto" : `${a.abertos} caixas abertos`;
  return { tom: "aberto", texto: `${n}${sep}${a.lojaNome}` };
}

export function vendedorQueVemEscolhido(a: {
  vendedores: { id: string }[];
  ehCaixa: boolean;
  usuarioId: string;
  escolhido: string;
}): string {
  const naLista = (id: string) => a.vendedores.some((v) => v.id === id);
  if (a.escolhido && naLista(a.escolhido)) return a.escolhido;
  if (!a.ehCaixa && naLista(a.usuarioId)) return a.usuarioId;
  if (a.ehCaixa && a.vendedores.length === 1) return a.vendedores[0].id;
  return "";
}

export function vendedorPelaTecla(vendedores: { id: string }[], tecla: string): string | null {
  if (!/^[1-9]$/.test(tecla)) return null;
  return vendedores[Number(tecla) - 1]?.id ?? null;
}

/**
 * O vendedor da venda desde a Onda C (Q491, Q492): opcional, e "" é sem vendedor. `escolhido` é `null` enquanto
 * ninguém mexeu no campo, e então vale o vendedor ligado a quem lança (o Caixa não ganha padrão: ele continua
 * escolhendo). Mexer no campo ("" inclusive) vale sempre, desde que o vendedor ainda esteja na lista. Com franqueado,
 * vendedor nunca. A tecla 0 do balcão escolhe "Sem vendedor" (fica no componente: `vendedorPelaTecla` só conhece 1 a 9).
 */
export function vendedorDaVenda(a: {
  vendedores: { id: string; user_id: string | null }[];
  ehCaixa: boolean;
  usuarioId: string;
  escolhido: string | null;
  comFranqueado: boolean;
}): string {
  if (a.comFranqueado) return "";
  if (a.escolhido === "") return "";
  if (a.escolhido && a.vendedores.some((v) => v.id === a.escolhido)) return a.escolhido;
  if (a.ehCaixa) return "";
  return a.vendedores.find((v) => v.user_id === a.usuarioId)?.id ?? "";
}

export function formaPedeClienteDeVerdade(kind: string): boolean {
  return kind === "cheque" || kind === "boleto" || kind === "fiado";
}
