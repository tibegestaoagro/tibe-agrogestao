import Link from "next/link";
import { Chamada } from "../_components/chamada";
import { Figura } from "../_components/figura";
import { Subtitulo, Tarefa } from "../_components/tarefa";
import { NOS_DE_SISTEMA_DO_EMPORIO } from "@/lib/emporio/nos-de-sistema";
import { BASE_DO_EMPORIO } from "./indice";

const B = BASE_DO_EMPORIO;

/** A lista de fábrica sai do mapa da tela, para o Manual e a tela dizerem a mesma coisa. */
function ListaDosNosDeSistema() {
  const grupos = [
    { titulo: "Nas despesas", tipo: "despesa" as const },
    { titulo: "Nas receitas", tipo: "receita" as const },
  ];
  return (
    <>
      {grupos.map((g) => (
        <span key={g.tipo} className="mt-2 block">
          <strong>{g.titulo}</strong>
          <ul className="list-disc space-y-1 pl-5">
            {Object.values(NOS_DE_SISTEMA_DO_EMPORIO)
              .filter((n) => n.tipo === g.tipo)
              .map((n) => (
                <li key={n.nome_original}>
                  <strong>{n.nome_original}</strong>: o sistema lança aqui {n.finalidade}.
                </li>
              ))}
          </ul>
        </span>
      ))}
    </>
  );
}

/** Centros de custo: a árvore onde cada despesa e cada receita é classificada. */
export function ParteDeCentrosDeCusto() {
  return (
    <div className="space-y-2">
      <p>
        Abra <strong>Financeiro</strong> e <strong>Centros de custo</strong>. É o lugar onde se decide <strong>em que gaveta do
        resultado cada despesa cai</strong>: aluguel, energia, frete, tarifa do banco. A tela é uma árvore com duas raízes,{" "}
        <strong>Despesas</strong> e <strong>Receitas</strong>. Dentro delas ficam os <strong>subcentros</strong>, e é neles que
        os lançamentos entram. Quem cuida do dinheiro (o Dono, o Gerente geral e o Financeiro) muda a árvore. O Gestor abre a
        tela só para ler. O Vendedor e o Caixa não veem o item no menu.
      </p>
      <Chamada tipo="saiba">
        <p>
          Só o subcentro do último nível recebe despesa. Um centro que já tem subcentros dentro serve para agrupar, e um
          subcentro que já tem lançamentos não ganha subcentros novos: mova os lançamentos antes. O número de cada subcentro é
          criado pelo sistema e <strong>nunca muda</strong>, nem quando você muda o nome ou move o subcentro de lugar. O{" "}
          <strong>Código</strong> em texto (como 01.01.03) é seu: aparece na frente do nome e você pode digitar ou mudar quando
          quiser.
        </p>
      </Chamada>

      <Subtitulo id="arvore">A árvore</Subtitulo>
      <Tarefa
        paraQueServe="Ver todos os centros de custo de uma vez, achar um e saber quais já vêm prontos do sistema."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Centros de custo</strong>. Clique em <strong>Expandir tudo</strong> para abrir os níveis, ou na setinha de um centro para abrir só ele. <strong>Recolher tudo</strong> fecha de novo.</>,
          <>Use a busca para achar pelo nome ou pelo número do código. O filtro de situação mostra os <strong>ativos</strong>, os <strong>inativos</strong> ou todos.</>,
          <>Os centros com a marca <strong>Do sistema</strong> já vêm prontos, e o Empório lança neles por conta própria. Embaixo de cada um a tela diz <strong>O sistema lança aqui</strong> e o que ele lança. A lista de fábrica está logo abaixo. Eles não se inativam e não ganham subcentros, mas podem ser postos dentro de um grupo seu, com <strong>Mover</strong> (o frete, por exemplo, pode morar dentro de um grupo Logística). As duas raízes não se movem.
            <ListaDosNosDeSistema />
          </>,
          <>O <strong>nome</strong> de um centro do sistema e das duas raízes <strong>não se troca</strong>: o sistema lança nele sempre a mesma coisa, e um nome de grupo ali faria o relatório mostrar uma coisa com o nome de outra. Para organizar, crie o grupo com <strong>Novo centro</strong> e mova o centro do sistema para dentro dele. O <strong>código</strong> e a <strong>descrição</strong> podem mudar, pelo <strong>Editar</strong>. Se um centro do sistema foi renomeado antes, a tela mostra <strong>Nome original</strong> embaixo dele: clique nele, em <strong>Editar</strong>, em <strong>Voltar ao nome original</strong> e em <strong>Salvar</strong>.</>,
          <>Clique no nome de um centro para escolhê-lo. Embaixo dele aparecem os botões do que dá para fazer ali.</>,
        ]}
        problemas={[
          {
            quando: "Não acho um centro que criei",
            fazer: "Confira o filtro de situação (talvez esteja em Ativos e o centro esteja inativo) e limpe a busca.",
          },
          {
            quando: "Os botões de criar e editar não aparecem",
            fazer: "A tela está só para leitura. Quem muda a árvore é o Dono, o Gerente geral ou o Financeiro.",
          },
        ]}
      >
        <Figura id="centros-arvore" />
      </Tarefa>

      <Subtitulo id="subcentro">Criar, editar e inativar um subcentro</Subtitulo>
      <Tarefa
        paraQueServe="Abrir uma gaveta nova para uma despesa que ainda não tem lugar, ou arrumar o nome de uma que já existe."
        passos={[
          <>Há dois caminhos. O primeiro: no alto da tela, clique em <strong>Novo centro</strong>, escolha o <strong>Tipo</strong> (Despesa ou Receita) e <strong>Onde fica</strong>. O segundo: clique no centro onde o novo vai ficar (por exemplo, <strong>Despesas</strong>) e em <strong>Novo subcentro</strong>.</>,
          <>Digite o <strong>Nome</strong> (por exemplo, Energia elétrica) e, se quiser, a <strong>Descrição</strong>. No segundo caminho, o campo <strong>Fica dentro de</strong> só mostra onde ele vai entrar.</>,
          <>Clique em <strong>Criar centro</strong> (ou <strong>Criar subcentro</strong>). Ele entra no fim da lista, com o código que o sistema escolheu.</>,
          <>Para mudar o nome ou a descrição, clique no subcentro e em <strong>Editar</strong>. No campo <strong>Código</strong>, digite o código da sua planilha (até 20 caracteres, sem repetir o de outro centro). Deixar em branco tira o código.</>,
          <>Para parar de usar um subcentro, clique em <strong>Inativar</strong> e confirme. Ele e os subcentros dele deixam de receber lançamentos novos, e o histórico continua aparecendo. <strong>Reativar</strong> traz só aquele de volta.</>,
        ]}
        problemas={[
          {
            quando: "Não aparece Novo subcentro num centro",
            fazer: "Ou o centro é do sistema (ao clicar nele, a tela explica o motivo), ou já tem lançamentos dentro. Use Novo centro, no alto da tela: ele cria em qualquer lugar que aceite filho. Ou mova os lançamentos antes.",
          },
          {
            quando: "“Este centro é do sistema e não recebe subcentros.”",
            fazer: "Os centros com a marca Do sistema não ganham subcentros. Use Novo centro, no alto da tela, para criar o novo dentro de Despesas, de Receitas ou de um centro seu. Para agrupar, crie o grupo e mova o centro do sistema para dentro dele.",
          },
        ]}
      >
        <Figura id="centros-acoes" />
        <Figura id="centros-novo-subcentro" />
      </Tarefa>

      <Subtitulo id="agrupar-sistema">Organizar os centros do sistema em grupos</Subtitulo>
      <Tarefa
        paraQueServe="Pôr os centros do sistema dentro de grupos seus (por exemplo, Logística ou Despesas financeiras), sem mudar o que o sistema lança neles."
        passos={[
          <>No alto da tela, clique em <strong>Novo centro</strong> e crie o grupo (por exemplo, Despesas financeiras). Deixe <strong>Onde fica</strong> em <strong>Despesas</strong>.</>,
          <>Clique no centro do sistema que você quer guardar nele e em <strong>Mover</strong>.</>,
          <>Em <strong>Novo lugar</strong>, escolha o grupo e confirme.</>,
          <>Pronto: os lançamentos continuam no centro, e o sistema continua lançando nele. Só a posição mudou.</>,
        ]}
        problemas={[
          {
            quando: "O grupo novo não aparece em Novo lugar",
            fazer: "Só entram na lista os grupos que não são do sistema e ainda não têm lançamentos. Crie o grupo vazio com Novo centro.",
          },
        ]}
      />

      <Subtitulo id="importar-planilha">Importar a planilha de centros</Subtitulo>
      <Tarefa
        paraQueServe="Criar de uma vez só os centros de despesa que já estão numa planilha do Excel, em vez de digitar um por um. Quem importa é o Dono, o Gerente geral ou o Financeiro."
        passos={[
          <>Na tela <strong>Centros de custo</strong>, clique em <strong>Importar planilha</strong>. Em <strong>Arquivo da planilha</strong>, escolha o arquivo <strong>.xlsx</strong>. Ele é lido no seu computador: nada vai para o sistema antes da sua confirmação.</>,
          <>A planilha precisa ter as colunas <strong>Código</strong>, <strong>Código pai</strong> e <strong>Descrição</strong>. As colunas <strong>Nível</strong>, <strong>Aceita despesa</strong>, <strong>Comportamento</strong>, <strong>Natureza</strong>, <strong>Recorrência</strong> e <strong>Efeito financeiro</strong> são lidas se existirem. Qualquer outra (como <strong>Situação</strong> e <strong>Observação</strong>) é ignorada. As colunas são achadas pelo nome, não pela posição, e a primeira aba que tem Código e Descrição é a usada.</>,
          <>Em <strong>Vale a partir de</strong>, escolha desde quando a classificação (comportamento, natureza, recorrência e desembolso) vale. Já vem o primeiro dia do mês. Clique em <strong>Ver prévia</strong>.</>,
          <>A prévia mostra, linha por linha, o que vai acontecer: <strong>Criar</strong>, <strong>Já existe</strong>, <strong>Reposicionar</strong> (um centro do sistema que sai da raiz e vai para o lugar que a planilha manda) ou <strong>Recusada</strong>. No alto, os totais. Avisos (como o nível da planilha diferente do lugar na árvore) aparecem sem recusar a linha.</>,
          <>Se nenhuma linha foi recusada, clique em <strong>Importar N centros</strong>. A importação é tudo ou nada: ou entram todos, ou nenhum.</>,
        ]}
        problemas={[
          {
            quando: "A prévia mostra linhas Recusadas e o botão de importar fica desligado",
            fazer: "Cada recusa diz a linha e a coluna, por exemplo “Linha 12: o código pai 99.99 não existe na planilha nem na conta” ou “Comportamento 'Mensalzinho' não é um valor aceito”. Corrija na planilha e escolha o arquivo de novo. Nada é gravado enquanto houver recusa.",
          },
          {
            quando: "Importei a mesma planilha duas vezes: vai duplicar?",
            fazer: "Não. O centro cujo código já existe aparece como Já existe e não muda nada. Se tudo já existe, a prévia diz isso e o botão fica desligado.",
          },
          {
            quando: "“Não consegui abrir este arquivo”",
            fazer: "Use uma planilha .xlsx (não .xls nem .csv). Salve de novo no Excel nesse formato.",
          },
          {
            quando: "“A aba Cadastro não tem a coluna Código pai” ou “Não achei uma aba com as colunas Código e Descrição”",
            fazer: "A planilha precisa dessas três colunas, e a de Código pai pode ficar vazia nos centros de primeiro nível (eles entram dentro da raiz Despesas). Confira o nome da coluna no cabeçalho.",
          },
        ]}
      >
        <Figura id="centros-importar-previa" />
        <Chamada tipo="saiba">
          <p>
            Os centros do sistema (frete, taxas de cartão, tarifas bancárias e antecipação) nunca são criados de novo: quando a
            planilha traz o código de um deles, a importação o <strong>reposiciona</strong>, com o código da planilha. O nome continua o do sistema, porque o nome de um centro do sistema não se troca.
            Os lançamentos que já estavam ligados a ele continuam ligados. Natureza em branco ou <strong>A validar</strong>{" "}
            fica em branco. A natureza <strong>Tributária sobre resultado</strong> (IRPJ, CSLL) existe para os impostos sobre o
            lucro.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="mover">Mudar de lugar e mudar a ordem</Subtitulo>
      <Tarefa
        paraQueServe="Pôr um subcentro dentro de outro centro, ou deixar a lista na ordem que você quer ler."
        passos={[
          <>Para <strong>mover</strong>, clique no subcentro e em <strong>Mover</strong>. Escolha o <strong>Novo lugar</strong> e confirme. Ele vai com tudo o que tem dentro e entra no fim da lista do novo lugar. Não dá para mover um centro para dentro dele mesmo nem para dentro de um subcentro seu.</>,
          <>Para <strong>mudar a ordem</strong> entre irmãos, arraste a linha pelo ícone de pontinhos, ou clique no subcentro e use <strong>Alt</strong> com a seta para cima ou para baixo.</>,
          <>A ordem muda só na tela. Use <strong>Desfazer</strong> e <strong>Refazer</strong> à vontade e, quando estiver bom, clique em <strong>Salvar ordem</strong>. Sair da tela sem salvar joga a mudança fora.</>,
        ]}
        problemas={[
          {
            quando: "“Há uma ordem não salva em outro grupo”",
            fazer: "A ordem vale para um grupo de irmãos por vez. Clique em Salvar ordem ou em Descartar ordem e depois mexa no outro grupo.",
          },
          {
            quando: "Não consigo arrastar quando a busca está preenchida",
            fazer: "Limpe a busca. Com ela ligada, a lista não mostra todos os irmãos, e a ordem ficaria errada.",
          },
        ]}
      />

      <Subtitulo id="classificacao">Classificação do subcentro</Subtitulo>
      <Tarefa
        paraQueServe="Dizer que tipo de despesa é aquela: se o valor é parecido todo mês, se é custo de tocar a loja ou do dinheiro, se se repete e se sai dinheiro de verdade."
        passos={[
          <>Clique num subcentro de despesa e em <strong>Classificação</strong>.</>,
          <>Escolha o <strong>Comportamento</strong> (<strong>Fixo</strong>, quando o valor é o mesmo todo mês, como o aluguel, ou <strong>Variável</strong>, quando muda com a venda, como a comissão) e a <strong>Natureza</strong> (<strong>Operacional</strong>, do dia a dia da loja, ou <strong>Financeira</strong>, como juros e tarifas).</>,
          <>Diga se é <strong>Recorrente</strong> (se repete) e se tem <strong>Desembolso</strong> (se sai dinheiro: uma despesa sem saída, como a depreciação, fica em Não).</>,
          <>Em <strong>Vale a partir de</strong>, escolha a data em que a classificação começa. Clique em <strong>Salvar classificação</strong>.</>,
        ]}
        problemas={[
          {
            quando: "Mudei a classificação e as despesas antigas não mudaram",
            fazer: "É de propósito. Cada lançamento usa a classificação que valia na data dele. Mudar vale daqui em diante.",
          },
        ]}
      >
        <Figura id="centros-classificacao" />
      </Tarefa>

      <Subtitulo id="lancamentos">Ver os lançamentos de um subcentro</Subtitulo>
      <Tarefa
        paraQueServe="Conferir tudo o que foi classificado num subcentro, inclusive o que foi cancelado."
        passos={[
          <>Clique no subcentro e em <strong>Ver lançamentos</strong>.</>,
          <>A lista mostra cada lançamento com o <strong>Vence</strong>, o <strong>Valor</strong> e a <strong>Situação</strong>, e o cancelado aparece marcado como <strong>Cancelado</strong>. Clique num lançamento para abrir o detalhe.</>,
        ]}
        problemas={[
          {
            quando: "“Este centro tem subcentros”",
            fazer: "Só os subcentros guardam lançamentos. Volte à árvore e abra um dos subcentros de dentro.",
          },
        ]}
      >
        <Figura id="centros-lancamentos" />
      </Tarefa>

      <Subtitulo id="reclassificar">Reclassificar uma despesa e abrir exceção</Subtitulo>
      <Tarefa
        paraQueServe="Tirar uma despesa de A classificar, ou de um subcentro errado, e pô-la no lugar certo."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>A pagar</strong>. A lista tem a coluna <strong>Subcentro</strong>, e o filtro <strong>Filtrar por subcentro</strong> mostra só as contas de um deles (use A classificar para achar o que ficou por arrumar).</>,
          <>Na linha da conta, clique em <strong>Reclassificar</strong>, escolha o <strong>Subcentro</strong> e confirme em <strong>Reclassificar</strong>. Quem reclassifica é o Dono, o Gerente geral ou o Financeiro.</>,
          <>Para mudar a classificação de <strong>um lançamento só</strong> (sem mexer no subcentro), abra o detalhe da conta e, em <strong>Exceção de classificação</strong>, clique em <strong>Abrir exceção</strong>. Escolha o que muda e escreva o <strong>Motivo</strong>, que é obrigatório e fica registrado com quem fez e quando.</>,
          <>Para voltar atrás, clique em <strong>Remover exceção</strong> e confirme: o lançamento volta a seguir o subcentro.</>,
        ]}
        problemas={[
          {
            quando: "Não aparece o botão Reclassificar",
            fazer: "É do dinheiro: o Dono, o Gerente geral e o Financeiro. O Gestor vê a coluna, mas não muda.",
          },
        ]}
      />
      <Chamada tipo="atencao">
        <p>
          As despesas que já existiam antes dos centros de custo foram para <strong>A classificar</strong> (ou para um centro
          do sistema, quando o sistema soube o que era, como o frete e a tarifa do banco). Elas continuam valendo no
          resultado. Reclassifique aos poucos, uma conta de cada vez, quando puder.
        </p>
      </Chamada>
      <Chamada tipo="saiba">
        <p>
          Todo lançamento novo diz o subcentro: a conta avulsa <strong>exige</strong> a escolha, e a despesa fixa e a regra do
          Vendeu, Pagou aceitam uma. Deixada em branco, a despesa vai para A classificar. Veja{" "}
          <Link className="underline" href={`${B}/a-pagar#contas`}>A pagar e despesas</Link>.
        </p>
      </Chamada>
    </div>
  );
}
