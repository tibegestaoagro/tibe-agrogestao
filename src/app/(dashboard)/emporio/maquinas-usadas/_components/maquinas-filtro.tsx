import { AbasDaTela } from "../../_components/abas-da-tela";

/** Filtro por situação: links, com a escolha na URL. A loja é a do topo (cookie). */
export function MaquinasFiltro({ situacao }: { situacao: string }) {
  const href = (valor: string) => (valor ? `/emporio/maquinas-usadas?situacao=${valor}` : "/emporio/maquinas-usadas");
  return (
    <AbasDaTela
      rotulo="Filtrar por situação"
      atual={situacao}
      abas={[
        { valor: "", rotulo: "Todas", href: href("") },
        { valor: "em_reforma", rotulo: "Em reforma", href: href("em_reforma") },
        { valor: "disponivel", rotulo: "Disponível", href: href("disponivel") },
        { valor: "vendida", rotulo: "Vendida", href: href("vendida") },
      ]}
    />
  );
}
