import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigir } from "@/lib/emporio/papel";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { garantirEstruturaDoEmporio } from "@/lib/emporio/estrutura";
import { proximoNumero } from "@/lib/emporio/numeracao";
import {
  NOS_DE_SISTEMA_DA_PLANILHA,
  erroDeCelulaNaoTexto,
  normalizarTexto,
  traduzirLinhaDaPlanilha,
  type LinhaDaPlanilha,
  type ValoresDaLinha,
} from "@/lib/emporio/centros-planilha";
import { diaValido, efeitosDaVigencia, exigirPaiQueAceita, lerTodos, type Linha } from "@/lib/actions/emporio-centros-de-custo";
import { guardaDoPeriodo } from "@/lib/emporio/fechamento";
import { dadosDoNoDeSistema } from "@/lib/emporio/nos-de-sistema";
import type { Ator } from "@/lib/actions/emporio-catalogo";

export type { LinhaDaPlanilha } from "@/lib/emporio/centros-planilha";

/**
 * Meu Empório, Entrega 4c-1b: importação da planilha de centros de custo (C65 a C72).
 * Tudo ou nada: a prévia (`dry_run`) e a gravação passam pelo MESMO plano, e a gravação só roda sem
 * nenhuma recusa. Reimportar não duplica: o código que já existe na conta aparece como "existe".
 */

export type AcaoDaLinha = "criar" | "existe" | "mover_sistema" | "recusa";

export type LinhaImportadaView = {
  linha: number;
  codigo: string;
  descricao: string;
  acao: AcaoDaLinha;
  motivo?: string;
  avisos: string[];
};

export type ImportacaoView = {
  dry_run: boolean;
  rows: LinhaImportadaView[];
  totals: { criar: number; existe: number; mover_sistema: number; recusa: number };
};

const MAX_LINHAS = 1000;

type Item = {
  linha: number;
  codigo: string;
  descricao: string;
  acao: AcaoDaLinha;
  motivo?: string;
  avisos: string[];
  paiCodigo: string | null;
  valores: ValoresDaLinha;
  sistemaId?: string;
  bruto: LinhaDaPlanilha;
};

const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

type PaiResolvido =
  | { tipo: "raiz"; no: Linha }
  | { tipo: "arquivo"; item: Item }
  | { tipo: "conta"; no: Linha }
  | { tipo: "recusa"; motivo: string };

export async function importarCentrosAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { rows: LinhaDaPlanilha[]; valid_from?: string; dry_run: boolean },
): Promise<ActionResult<ImportacaoView>> {
  const neg = await exigir(db, ator, "dinheiro", "importar centros de custo");
  if (neg) return neg;
  if (!Array.isArray(input?.rows) || input.rows.length === 0) {
    return fail("VALIDATION_ERROR", "A planilha não tem nenhuma linha para importar.", 422, "rows");
  }
  if (input.rows.length > MAX_LINHAS) {
    return fail("VALIDATION_ERROR", `A planilha tem ${input.rows.length} linhas: o limite é ${MAX_LINHAS}.`, 422, "rows");
  }
  if (typeof input?.dry_run !== "boolean") return fail("VALIDATION_ERROR", "Informe se é só a prévia.", 422, "dry_run");
  const dryRun = input.dry_run;
  let desde: Date | null;
  if (input.valid_from === undefined || input.valid_from === "") {
    desde = diaValido(`${diaIsoEmBrasilia(new Date()).slice(0, 8)}01`);
  } else {
    desde = diaValido(input.valid_from);
  }
  if (!desde) return fail("VALIDATION_ERROR", "Informe a data de início (AAAA-MM-DD).", 422, "valid_from");
  const validFrom = desde;
  const rows = input.rows;

  return runSerializableTenantTransaction(
    db,
    async (tx): Promise<ActionResult<ImportacaoView>> => {
      await garantirEstruturaDoEmporio(tx);
      const todos = await lerTodos(tx);
      const lista = [...todos.values()];
      const raiz = lista.find((c) => c.parent_id === null && c.system_key === null && c.type === "despesa") as Linha;
      const daConta = new Map<string, Linha>();
      for (const c of lista) if (c.code_label) daConta.set(c.code_label, c);

      // Primeira passada: validação de cada linha, repetição no arquivo e ação.
      const itens: Item[] = [];
      const porCodigo = new Map<string, Item>();
      rows.forEach((r, i) => {
        const linha = Number.isInteger(r?.linha) ? (r.linha as number) : i + 1;
        const codigo = texto(r?.codigo);
        const descricao = texto(r?.descricao);
        const { valores, erros } = traduzirLinhaDaPlanilha({ ...r, linha });
        const item: Item = {
          linha,
          codigo,
          descricao,
          acao: "criar",
          avisos: [],
          paiCodigo: texto(r?.codigo_pai) || null,
          valores,
          bruto: r,
        };
        const recusar = (m: string) => {
          item.acao = "recusa";
          item.motivo = m;
        };
        const naoTexto = erroDeCelulaNaoTexto({ ...r, linha });
        if (naoTexto) recusar(naoTexto);
        else if (!codigo) recusar(`Linha ${linha}: falta o Código.`);
        else if (codigo.length > 20) recusar(`Linha ${linha}: o Código ${codigo} passa de 20 caracteres.`);
        else if (!descricao) recusar(`Linha ${linha}: falta a Descrição.`);
        else if (descricao.length > 120) recusar(`Linha ${linha}: a Descrição passa de 120 letras.`);
        else if (porCodigo.has(codigo)) recusar(`Linha ${linha}: o código ${codigo} já aparece na linha ${(porCodigo.get(codigo) as Item).linha}.`);
        else if (erros.length > 0) recusar(erros.join(" "));
        itens.push(item);
        if (item.acao === "recusa") return;
        porCodigo.set(codigo, item);
        const chave = NOS_DE_SISTEMA_DA_PLANILHA[codigo];
        const dono = daConta.get(codigo);
        if (dono && chave && dono.system_key !== chave) {
          // O código é o lugar de um nó de sistema, mas um centro comum já o ocupa: dizer "existe" esconderia o nó.
          const no = lista.find((c) => c.system_key === chave);
          recusar(`Linha ${linha}: o código ${codigo} está no centro ${dono.name}, mas é o lugar do centro do sistema ${no?.name ?? chave}. Mude o código de ${dono.name} antes de importar.`);
          return;
        }
        if (dono) {
          item.acao = "existe";
          return;
        }
        if (chave) {
          const no = lista.find((c) => c.system_key === chave);
          if (!no) recusar(`Linha ${linha}: o centro do sistema para o código ${codigo} não foi encontrado na conta.`);
          else if (no.code_label) recusar(`Linha ${linha}: o centro do sistema ${no.name} já tem o código ${no.code_label}.`);
          else {
            item.acao = "mover_sistema";
            item.sistemaId = no.id;
            // O nó renomeado antes da trava fica com o nome que tem: a frase não o chama de "nome do sistema".
            if (normalizarTexto(no.name) !== normalizarTexto(descricao)) {
              const original = dadosDoNoDeSistema(no.system_key)?.nome_original;
              item.avisos.push(no.name === original ? `Fica com o nome do sistema: ${no.name}.` : `Fica com o nome que já tem: ${no.name}.`);
            }
          }
        }
      });

      const resolverPai = async (item: Item): Promise<PaiResolvido> => {
        if (item.paiCodigo === null) return { tipo: "raiz", no: raiz };
        const doArquivo = porCodigo.get(item.paiCodigo);
        if (doArquivo && doArquivo.acao !== "existe") {
          if (doArquivo.acao === "recusa") {
            return { tipo: "recusa", motivo: `Linha ${item.linha}: o código pai ${item.paiCodigo} (linha ${doArquivo.linha}) foi recusado.` };
          }
          if (doArquivo.acao === "mover_sistema") {
            return { tipo: "recusa", motivo: `Linha ${item.linha}: o código pai ${item.paiCodigo} é um centro do sistema e não recebe subcentros.` };
          }
          // O ciclo: subir pelos pais que nascem nesta importação até voltar à própria linha.
          const visto = new Set<Item>([item]);
          for (let cur: Item | undefined = doArquivo; cur; cur = cur.paiCodigo ? porCodigo.get(cur.paiCodigo) : undefined) {
            if (visto.has(cur)) {
              return { tipo: "recusa", motivo: `Linha ${item.linha}: o código pai ${item.paiCodigo} forma um ciclo com ele mesmo.` };
            }
            visto.add(cur);
            if (cur.acao !== "criar") break;
          }
          return { tipo: "arquivo", item: doArquivo };
        }
        const no = daConta.get(item.paiCodigo);
        if (!no) return { tipo: "recusa", motivo: `Linha ${item.linha}: o código pai ${item.paiCodigo} não existe na planilha nem na conta.` };
        if (no.type !== "despesa") {
          return { tipo: "recusa", motivo: `Linha ${item.linha}: o código pai ${item.paiCodigo} é de receita, e a planilha é de despesa.` };
        }
        const recusa = await exigirPaiQueAceita(tx, no, item.acao === "mover_sistema" && no.id === todos.get(item.sistemaId as string)?.parent_id);
        if (recusa) return { tipo: "recusa", motivo: `Linha ${item.linha}: o código pai ${item.paiCodigo}: ${recusa.message}` };
        return { tipo: "conta", no };
      };

      // Segunda passada: pais. Repete até estabilizar, porque a recusa de um pai recusa os filhos.
      const pais = new Map<Item, PaiResolvido>();
      for (let mudou = true; mudou; ) {
        mudou = false;
        for (const item of itens) {
          if (item.acao !== "criar" && item.acao !== "mover_sistema") continue;
          const p = await resolverPai(item);
          pais.set(item, p);
          if (p.tipo === "recusa") {
            item.acao = "recusa";
            item.motivo = p.motivo;
            porCodigo.set(item.codigo, item);
            mudou = true;
          }
        }
      }

      // Avisos: o nível e "aceita despesa" não se gravam, o sistema os deriva da árvore.
      const comFilhos = new Set<string>();
      for (const it of itens) if (it.acao !== "recusa" && it.paiCodigo) comFilhos.add(it.paiCodigo);
      const profundidade = (item: Item): number => {
        const p = pais.get(item);
        if (!p || p.tipo === "raiz" || p.tipo === "recusa") return 1;
        if (p.tipo === "arquivo") return profundidade(p.item) + 1;
        let n = 0;
        for (let c: Linha | undefined = p.no; c && c.parent_id; c = todos.get(c.parent_id)) n += 1;
        return n + 1;
      };
      for (const item of itens) {
        if (item.acao !== "criar" && item.acao !== "mover_sistema") continue;
        const nivel = texto(item.bruto.nivel);
        const real = profundidade(item);
        if (nivel && nivel !== String(real)) {
          item.avisos.push(`Nível ${nivel} informado, mas o centro fica no nível ${real} da árvore (o sistema usa o lugar na árvore).`);
        }
        const aceita = normalizarTexto(item.bruto.aceita_despesa);
        const folha = !comFilhos.has(item.codigo);
        if (aceita === "sim" && !folha) item.avisos.push("Aceita despesa 'Sim', mas o centro tem subcentros: só as folhas recebem lançamento.");
        if (aceita === "nao" && folha) item.avisos.push("Aceita despesa 'Não', mas o centro não tem subcentros: ele recebe lançamento.");
      }

      const totals = { criar: 0, existe: 0, mover_sistema: 0, recusa: 0 };
      for (const it of itens) totals[it.acao] += 1;
      const view: ImportacaoView = {
        dry_run: dryRun,
        rows: itens.map((it) => ({
          linha: it.linha,
          codigo: it.codigo,
          descricao: it.descricao,
          acao: it.acao,
          ...(it.motivo ? { motivo: it.motivo } : {}),
          avisos: it.avisos,
        })),
        totals,
      };
      if (dryRun) return ok(view);
      if (totals.recusa > 0) {
        return fail(
          "IMPORT_HAS_ERRORS",
          `A planilha tem ${totals.recusa} ${totals.recusa === 1 ? "linha recusada" : "linhas recusadas"}. Corrija e envie de novo: nada foi gravado.`,
          422,
          "rows",
        );
      }

      // C118, econômico: a classificação vale de `valid_from` em diante, então toca os meses fechados que ela alcança.
      // Centro novo não tem vigência seguinte; o do sistema reposicionado pode ter.
      const efeitosDaClassificacao = [];
      for (const it of itens) {
        const v = it.valores;
        if (it.acao !== "criar" && it.acao !== "mover_sistema") continue;
        if (v.behavior === null && v.nature === null && v.recurring === null && v.cash === null) continue;
        efeitosDaClassificacao.push(...(await efeitosDaVigencia(tx, it.acao === "mover_sistema" ? (it.sistemaId as string) : "", validFrom)));
      }
      const fechado = await guardaDoPeriodo(tx, efeitosDaClassificacao);
      if (!fechado.ok) return fechado;

      // Gravação: cada centro nasce depois do pai, e os irmãos seguem a ordem da planilha.
      const fim = new Map<string, number>();
      const proximaOrdem = (paiId: string): number => {
        if (!fim.has(paiId)) {
          fim.set(paiId, lista.filter((c) => c.parent_id === paiId).reduce((m, c) => Math.max(m, c.sort_order), 0));
        }
        const n = (fim.get(paiId) as number) + 1;
        fim.set(paiId, n);
        return n;
      };
      const ids = new Map<Item, string>();
      const garantir = async (item: Item): Promise<string> => {
        const feito = ids.get(item);
        if (feito) return feito;
        const p = pais.get(item) as PaiResolvido;
        const paiId = p.tipo === "arquivo" ? await garantir(p.item) : (p as { no: Linha }).no.id;
        const sort_order = proximaOrdem(paiId);
        let id: string;
        if (item.acao === "mover_sistema") {
          id = item.sistemaId as string;
          // O nome do nó de sistema não se troca (`nomeTravado`): a planilha dá o código e o lugar, e a
          // Descrição dela fica de fora. Gravá-la aqui seria a mesma troca que a tela de Editar recusa.
          await tx.emporioCostCenter.update({
            where: { id },
            data: { code_label: item.codigo, parent_id: paiId, sort_order },
          });
        } else {
          const code = await proximoNumero(tx, "centro_de_custo");
          const criado = await tx.emporioCostCenter.create({
            data: scoped({ code, code_label: item.codigo, name: item.descricao, parent_id: paiId, sort_order, type: "despesa" as const }),
            select: { id: true },
          });
          id = criado.id;
        }
        ids.set(item, id);
        const v = item.valores;
        if (v.behavior !== null || v.nature !== null || v.recurring !== null || v.cash !== null) {
          const existente = await tx.emporioCostCenterClassification.findFirst({ where: { cost_center_id: id, valid_from: validFrom } });
          if (existente) {
            await tx.emporioCostCenterClassification.update({ where: { id: existente.id }, data: { ...v } });
          } else {
            await tx.emporioCostCenterClassification.create({
              data: scoped({ cost_center_id: id, valid_from: validFrom, ...v, created_by_user_id: ator.id }),
            });
          }
        }
        return id;
      };
      for (const item of itens) {
        if (item.acao === "criar" || item.acao === "mover_sistema") await garantir(item);
      }

      if (totals.criar + totals.mover_sistema > 0) {
        await registrarNoHistorico(tx, ator, {
          action: "centro_de_custo.importar",
          target_type: "centro_de_custo",
          target_id: raiz.id,
          summary: `Importou ${totals.criar} centros de custo da planilha (${totals.existe} já existiam, ${totals.mover_sistema} do sistema reposicionados)`,
        });
      }
      return ok(view);
    },
    undefined,
    { timeout: 60_000 },
  );
}
