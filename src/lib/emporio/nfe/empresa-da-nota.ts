import type { TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { formatarDocumento, normalizarCnpj } from "@/lib/contatos/cadastro";

/**
 * De quem é o documento recebido (Q517, Q518): a empresa da conta com aquele CNPJ e, sem ela, a loja ativa com ele. A loja
 * só vem quando não há dúvida, e é sugestão. Usado pela NF-e (o destinatário) e pelo CT-e (o tomador do frete).
 * `frase` muda só a abertura das recusas ("Esta nota é para" ou "Quem paga este frete é"): os códigos são os mesmos.
 * Tomador pessoa física (`tipo` "cpf") nunca é da conta.
 */
export async function empresaDaNota(
  db: TenantPrismaClient,
  cnpj: string,
  opcoes: { frase?: string; tipo?: "cnpj" | "cpf" } = {},
): Promise<ActionResult<{ empresa: { id: string; name: string }; lojaDaNota: string | null }>> {
  const frase = opcoes.frase ?? "Esta nota é para";
  const pessoaFisica = opcoes.tipo === "cpf";
  const paraODocumento = `${frase} o ${pessoaFisica ? "CPF" : "CNPJ"} ${formatarDocumento(cnpj)}`;
  let empresa = pessoaFisica
    ? null
    : await db.emporioCompany.findFirst({
        where: { document: cnpj },
        select: { id: true, name: true, archived_at: true },
      });
  // Q518: o CNPJ da nota pode ser o de uma LOJA da conta. A empresa vem primeiro; sem ela, a loja ativa com esse CNPJ.
  let lojaDaNota: string | null = null;
  if (empresa && !empresa.archived_at) {
    // A empresa e uma loja dela com o mesmo CNPJ (a matriz, depois de corrigir o CNPJ da empresa): a loja continua
    // sugerida. Loja de OUTRA empresa com esse CNPJ não conta, porque a nota é da empresa.
    const lojasDaEmpresa = await db.establishment.findMany({
      where: { document: cnpj, archived_at: null, company_id: empresa.id },
      select: { id: true },
      take: 2,
    });
    if (lojasDaEmpresa.length === 1) lojaDaNota = lojasDaEmpresa[0].id;
  }
  if (!empresa && !pessoaFisica) {
    const lojasDoCnpj = await db.establishment.findMany({
      where: { document: cnpj, archived_at: null },
      select: { id: true, name: true, company_id: true, company: { select: { name: true } } },
      orderBy: { name: "asc" },
    });
    if (lojasDoCnpj.length > 0) {
      if (new Set(lojasDoCnpj.map((l) => l.company_id)).size > 1) {
        const quais = lojasDoCnpj.map((l) => `${l.name} (${l.company.name})`);
        const lista = quais.length > 8 ? `${quais.slice(0, 8).join(", ")} e mais ${quais.length - 8}` : quais.join(", ");
        return fail(
          "NFE_CNPJ_EM_VARIAS_EMPRESAS",
          `${paraODocumento}, que está em lojas de empresas diferentes: ${lista}. Deixe esse CNPJ em uma só empresa, corrigindo em Lojas, e envie de novo.`,
          422,
          "file",
          { lojas: lojasDoCnpj.map((l) => ({ nome: l.name, empresa: l.company.name })) },
        );
      }
      empresa = await db.emporioCompany.findFirst({
        where: { id: lojasDoCnpj[0].company_id },
        select: { id: true, name: true, archived_at: true },
      });
      // Uma loja só: a nota já chega com ela escolhida. Mais de uma da mesma empresa: a pessoa escolhe no Lançar.
      if (empresa && lojasDoCnpj.length === 1) lojaDaNota = lojasDoCnpj[0].id;
    }
  }
  if (!empresa) {
    // Q517: a recusa lista as empresas da conta (não arquivadas) para a pessoa ver qual CNPJ está errado.
    const empresas = (
      await db.emporioCompany.findMany({
        where: { archived_at: null },
        select: { name: true, document: true },
        orderBy: { name: "asc" },
      })
    ).map((e) => {
      // normalizarCnpj, e não só os dígitos: o CNPJ alfanumérico da Receita tem letras.
      const documento = normalizarCnpj(e.document ?? "");
      return { nome: e.name, documento: documento.length === 14 ? documento : null };
    });
    // Q518: e as lojas ativas com CNPJ, porque a nota também vale pelo CNPJ da loja.
    const lojas = (
      await db.establishment.findMany({
        where: { archived_at: null, document: { not: null } },
        select: { name: true, document: true },
        orderBy: { name: "asc" },
      })
    )
      .map((l) => ({ nome: l.name, documento: normalizarCnpj(l.document ?? "") }))
      .filter((l) => l.documento.length > 0);
    const abertura = `${paraODocumento}, que não é de nenhuma empresa desta conta.`;
    if (empresas.length === 0) {
      return fail(
        "NFE_OUTRO_CNPJ",
        `${abertura} A conta ainda não tem empresa cadastrada: cadastre em Configurações > Empresas.`,
        422,
        "file",
        { empresas, lojas },
      );
    }
    const resumir = (itens: string[]) => (itens.length > 8 ? `${itens.slice(0, 8).join(", ")} e mais ${itens.length - 8}` : itens.join(", "));
    const listaEmpresas = resumir(empresas.map((e) => `${e.nome} (${e.documento ? formatarDocumento(e.documento) : "sem CNPJ"})`));
    if (lojas.length === 0) {
      return fail(
        "NFE_OUTRO_CNPJ",
        `${abertura} Empresas da conta: ${listaEmpresas}. Se o CNPJ de alguma estiver errado, corrija em Configurações > Empresas.`,
        422,
        "file",
        { empresas, lojas },
      );
    }
    const listaLojas = resumir(lojas.map((l) => `${l.nome} (${formatarDocumento(l.documento)})`));
    return fail(
      "NFE_OUTRO_CNPJ",
      `${abertura} Empresas da conta: ${listaEmpresas}. Lojas com CNPJ: ${listaLojas}. Se algum estiver errado, corrija em Configurações > Empresas ou em Lojas.`,
      422,
      "file",
      { empresas, lojas },
    );
  }
  if (empresa.archived_at) {
    return fail("NFE_EMPRESA_ARQUIVADA", `${frase} a empresa ${empresa.name}, que está arquivada.`, 422, "file");
  }
  return ok({ empresa, lojaDaNota });
}
