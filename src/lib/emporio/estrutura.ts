import type { Prisma } from "@/generated/prisma/client";
import type { EmporioCostCenterSystemKey, EntryType } from "@/generated/prisma/enums";
import { scoped } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;

export type ChaveDeSistema = EmporioCostCenterSystemKey;

type Tipo = "despesa" | "receita";

/** Mesmos nomes, ordem e tipos do preenchimento da migração `20261130120000_emporio_empresa_e_centros`. */
const NOS_DE_SISTEMA: { chave: ChaveDeSistema; nome: string; tipo: Tipo }[] = [
  { chave: "mercadorias", nome: "Mercadorias para revenda", tipo: "despesa" },
  { chave: "frete", nome: "Frete de entrega", tipo: "despesa" },
  { chave: "taxas_cartao", nome: "Taxas de cartão", tipo: "despesa" },
  { chave: "antecipacao", nome: "Antecipação de recebíveis", tipo: "despesa" },
  { chave: "diferenca_caixa_falta", nome: "Diferença de caixa (falta)", tipo: "despesa" },
  { chave: "devolucoes", nome: "Devoluções de vendas", tipo: "despesa" },
  { chave: "tarifas_bancarias", nome: "Tarifas bancárias", tipo: "despesa" },
  { chave: "a_classificar", nome: "A classificar", tipo: "despesa" },
  { chave: "vendas", nome: "Vendas", tipo: "receita" },
  { chave: "acordo", nome: "Acordo de fiado", tipo: "receita" },
  { chave: "diferenca_caixa_sobra", nome: "Diferença de caixa (sobra)", tipo: "receita" },
  { chave: "receitas_a_classificar", nome: "Receitas a classificar", tipo: "receita" },
  { chave: "entre_empresas_receber", nome: "Entre empresas (a receber)", tipo: "receita" },
  { chave: "entre_empresas_pagar", nome: "Entre empresas (a pagar)", tipo: "despesa" },
];

const RAIZES: { nome: string; tipo: Tipo }[] = [
  { nome: "Despesas", tipo: "despesa" },
  { nome: "Receitas", tipo: "receita" },
];

const CHAVE_DO_CONTADOR = "centro_de_custo";

/**
 * Cria o que falta da estrutura do Empório da conta (empresa, as duas raízes, os 14 nós de
 * sistema e o contador de códigos), com o mesmo resultado do preenchimento da migração.
 * Idempotente. Chamar DENTRO de uma transação do client escopado.
 *
 * A corrida entre duas chamadas (`@@unique([tenant_id, document])` não protege documento nulo)
 * se resolve com um lock de aviso por conta, que vale até o fim da transação: a segunda espera
 * a primeira e então releia o que ela criou. Em transação serializável o conflito chega como
 * P2034, e `runSerializableTenantTransaction` repete inteira.
 */
export async function garantirEstruturaDoEmporio(
  tx: Tx,
): Promise<{ companyId: string; centros: Record<ChaveDeSistema, string> }> {
  // O client escopado não expõe o tenant, e a conta pode ainda não ter loja (a empresa nasce antes da
  // primeira): qualquer linha escopada da conta diz de quem ela é. Em produção sempre há usuário.
  const origem =
    (await tx.establishment.findFirst({ select: { tenant_id: true } })) ??
    (await tx.user.findFirst({ select: { tenant_id: true } })) ??
    (await tx.tenantProfile.findFirstOrThrow({ select: { tenant_id: true } }));
  const tenant_id = origem.tenant_id;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"emporio-estrutura:" + tenant_id}))`;

  let empresa = await tx.emporioCompany.findFirst({ orderBy: { created_at: "asc" }, select: { id: true } });
  if (!empresa) {
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenant_id }, select: { name: true, document: true } });
    const digitos = (tenant.document ?? "").replace(/\D/g, "");
    empresa = await tx.emporioCompany.create({
      data: scoped({ name: tenant.name, document: digitos.length === 14 ? digitos : null }),
      select: { id: true },
    });
  }
  const companyId = empresa.id;

  const existentes = await tx.emporioCostCenter.findMany({
    select: { id: true, code: true, parent_id: true, type: true, system_key: true },
  });
  let maiorCodigo = existentes.reduce((m, c) => Math.max(m, c.code), 0);
  const proximoCodigo = () => ++maiorCodigo;

  const raizes = {} as Record<Tipo, string>;
  for (const r of RAIZES) {
    let id = existentes.find((c) => c.parent_id === null && c.system_key === null && c.type === r.tipo)?.id;
    if (!id) {
      const code = proximoCodigo();
      id = (
        await tx.emporioCostCenter.create({
          data: scoped({ code, name: r.nome, sort_order: code, type: r.tipo }),
          select: { id: true },
        })
      ).id;
    }
    raizes[r.tipo] = id;
  }

  const centros = {} as Record<ChaveDeSistema, string>;
  const ordemNoTipo: Record<Tipo, number> = { despesa: 0, receita: 0 };
  for (const no of NOS_DE_SISTEMA) {
    ordemNoTipo[no.tipo] += 1;
    let id = existentes.find((c) => c.system_key === no.chave)?.id;
    if (!id) {
      id = (
        await tx.emporioCostCenter.create({
          data: scoped({
            code: proximoCodigo(),
            name: no.nome,
            parent_id: raizes[no.tipo],
            sort_order: ordemNoTipo[no.tipo],
            type: no.tipo,
            system_key: no.chave,
          }),
          select: { id: true },
        })
      ).id;
    }
    centros[no.chave] = id;
  }

  // O contador acompanha o maior código usado: o próximo `proximoNumero` não colide.
  const contador = await tx.emporioCounter.findFirst({ where: { key: CHAVE_DO_CONTADOR } });
  if (!contador) {
    await tx.emporioCounter.create({ data: scoped({ key: CHAVE_DO_CONTADOR, value: maiorCodigo }) });
  } else if (contador.value < maiorCodigo) {
    await tx.emporioCounter.update({ where: { id: contador.id }, data: { value: maiorCodigo } });
  }

  return { companyId, centros };
}

/** O id do centro de sistema; cria a estrutura se ainda não existir. */
export async function idDoCentroDeSistema(tx: Tx, chave: ChaveDeSistema): Promise<string> {
  const achado = await tx.emporioCostCenter.findFirst({ where: { system_key: chave }, select: { id: true } });
  if (achado) return achado.id;
  const { centros } = await garantirEstruturaDoEmporio(tx);
  return centros[chave];
}

/** O mesmo mapa (categoria, tipo) do preenchimento da migração; o que não casa cai nos "a classificar". */
export function chaveDeSistemaPara(categoria: string | null, tipo: EntryType): ChaveDeSistema {
  if (tipo === "expense") {
    switch (categoria) {
      case "Mercadorias para revenda": return "mercadorias";
      case "Frete de entrega": return "frete";
      case "Taxas de cartão": return "taxas_cartao";
      case "Antecipação de recebíveis": return "antecipacao";
      case "Diferença de caixa": return "diferenca_caixa_falta";
      case "Devoluções de vendas do Empório": return "devolucoes";
      default: return "a_classificar";
    }
  }
  switch (categoria) {
    case "Diferença de caixa": return "diferenca_caixa_sobra";
    case "Vendas do Empório": return "vendas";
    case "Acordo de fiado": return "acordo";
    default: return "receitas_a_classificar";
  }
}

/** O id da empresa quando há uma só ativa; `null` com nenhuma ou mais de uma (a pessoa escolhe). */
export async function empresaUnica(tx: Tx): Promise<string | null> {
  const ativas = await tx.emporioCompany.findMany({ where: { archived_at: null }, select: { id: true }, take: 2 });
  return ativas.length === 1 ? ativas[0].id : null;
}
