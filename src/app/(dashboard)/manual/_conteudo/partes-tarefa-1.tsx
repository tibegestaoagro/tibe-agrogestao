import Link from "next/link";
import { Chamada } from "../_components/chamada";
import { Animacao } from "../_components/animacao";
import { Figura } from "../_components/figura";
import { Subtitulo, Tarefa } from "../_components/tarefa";
import { BASE_DO_EMPORIO } from "./indice";

const B = BASE_DO_EMPORIO;

function Lista({ itens }: { itens: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-texto marker:text-texto-discreto">
      {itens.map((i, n) => (
        <li key={n}>{i}</li>
      ))}
    </ul>
  );
}

export function ParteDePrimeirosPassos() {
  return (
    <div className="space-y-2">
    <Tarefa
      paraQueServe="Deixar a loja pronta para vender, na ordem certa, para os números do resultado não saírem errados."
      passos={[
        <>Abra <strong>Início</strong>, no menu do Meu Empório. O cartão <strong>Primeiros passos</strong> fica por último, depois de <strong>Precisa de você</strong>, dos números do dia e dos <strong>Atalhos</strong>. Só o Gestor, o Gerente geral e o Dono o veem.</>,
        "Faça primeiro os itens essenciais: sem eles o resultado da loja fica marcado como estimado.",
        "Clique em cada item. Ele abre o formulário certo: cadastre a loja, os produtos, o preço e o estoque inicial.",
        "Depois faça os recomendados: contas bancárias, formas de pagamento (em Configurações, Formas de pagamento), despesas fixas e Equipe.",
        "Quando os essenciais terminam, o cartão some sozinho.",
        <>Antes da primeira venda, abra <Link className="underline" href={`${B}/configuracoes`}>Configurações</Link>: preencha o cabeçalho de cada loja (CNPJ, endereço e telefones) e envie o logo. É o que sai no papel da venda e do orçamento. O cartão Primeiros passos não lembra disso.</>,
      ]}
      problemas={[
        {
          quando: "Aparece o aviso “Loja sem Gestor”",
          fazer: "É só um aviso. Enquanto ninguém for nomeado, você (Dono ou Gerente geral) cobre a loja. Nomeie um Gestor na Equipe quando quiser.",
        },
        {
          quando: "O cartão Primeiros passos sumiu e você quer ver de novo",
          fazer: "Ele só some quando os essenciais estão feitos. Se algo mudou (loja nova, por exemplo), ele volta.",
        },
      ]}
    >
      <Figura id="inicio-primeiros-passos" />
      <Figura id="estabelecimentos-lista" />
    </Tarefa>

    <Subtitulo>Como o Empório se organiza</Subtitulo>
    <p className="text-texto">
      O menu do Meu Empório vem em grupos, na ordem em que você trabalha. Cada pessoa vê só o que a sua função abre, e
      um grupo com um item só vira item solto.
    </p>
    <Lista
      itens={[
        <><strong>Início</strong> e <strong>Vender</strong>, no alto.</>,
        <><strong>Vendas</strong>: Vendas, Orçamentos, Clientes, Fiado, Franqueados e Vendedores.</>,
        <><strong>Estoque</strong>: Produtos, Estoque e Transferências.</>,
        <><strong>Compras</strong>: Compras, Notas recebidas e Fornecedores.</>,
        <><strong>Gestão de Máquinas</strong>, solta no menu, logo depois de Compras.</>,
        <><strong>Financeiro</strong>: Hoje, Caixa, A receber, A pagar, Encontro de contas, Aprovações, Fechamentos e Centros de custo.</>,
        <><strong>Estatísticas</strong>, solta no menu.</>,
        <><strong>Ajustes</strong>: Lojas, Equipe, Histórico e Configurações.</>,
      ]}
    />
    <p className="text-texto">
      O <strong>Início</strong> reúne o que precisa de você hoje. Quem é só Caixa não tem Início: entra direto em Vender.
    </p>
    <Lista
      itens={[
        <><strong>Precisa de você</strong>: os avisos do dia. Sem aviso, o bloco some.</>,
        <>Os números do dia: <strong>Vendas hoje</strong>, <strong>Vendas no mês</strong>, <strong>Entra hoje</strong> e <strong>Sai hoje</strong>. Quem não vê o dinheiro vê só os dois primeiros.</>,
        <><strong>Atalhos</strong>: os botões mais usados pela sua função.</>,
        <><strong>Primeiros passos</strong>, por último, só para o Gestor, o Gerente geral e o Dono, e só enquanto há pendência.</>,
      ]}
    />
    <Figura id="inicio" />
    <p className="text-texto">
      <strong>A loja do topo.</strong> Quem tem mais de uma loja vê, no alto, um seletor de loja. Escolha uma loja e as
      telas mostram só ela. Em <strong>Todas</strong>, mostram as lojas que você alcança, somadas. Quem tem uma loja só
      não vê o seletor.
    </p>
    <Lista
      itens={[
        "Ele vale em Início, Vendas, Orçamentos, Fiado, Estoque, Compras, Transferências, Hoje, A receber, A pagar, Estatísticas e Histórico.",
        "Ele some em Vender, Caixa, Produtos, Clientes, Aprovações e nas fichas (a de um produto, de um cliente, de uma venda). Ali o seletor do topo não manda.",
        "Um link que já leva a loja muda a loja do topo: a tela abre nessa loja, e as outras telas em que o seletor vale passam a mostrar a mesma.",
      ]}
    />
    <Figura id="loja-do-topo" />
    <p className="text-texto">
      <strong>O (i) ao lado do título.</strong> Em cada tela há um (i) junto do título. Passe o mouse ou toque nele: abre
      uma explicação curta. Alguns balões, como o da conferência com o banco (em Financeiro › Hoje e no extrato da
      conta), trazem também o link <strong>Ver no manual</strong>, que leva direto à seção certa deste manual.
    </p>
    </div>
  );
}

export function ParteDeEquipe() {
  return (
    <div className="space-y-2">
      <Tarefa
        paraQueServe="Cadastrar as pessoas que trabalham nas suas lojas e dizer o que cada uma pode fazer."
        passos={[
          <>Abra <strong>Meu Empório</strong>, <strong>Ajustes</strong> e <strong>Equipe</strong>. Só o Dono e o Gerente geral veem essa tela.</>,
          <>Clique em <strong>Cadastrar pessoa</strong>.</>,
          <>Preencha <strong>Nome</strong> e <strong>Email</strong>. Use o email que a pessoa realmente lê. O <strong>Telefone</strong> é opcional.</>,
          <>Escolha a <strong>Função</strong>: Gerente geral, Gestor, Vendedor ou Caixa. A função vale para todas as lojas da pessoa.</>,
          <>Em <strong>Lojas</strong>, marque as lojas em que ela trabalha. Gestor, Vendedor e Caixa precisam de pelo menos uma.</>,
          <>Se for Vendedor ou Administrativo, ligue em <strong>Chaves</strong> só as permissões extras de que a pessoa precisa. Todas começam desligadas. O Caixa não tem chaves.</>,
          <>Clique em <strong>Cadastrar</strong>. A pessoa ocupa uma das 50 vagas da equipe do Empório, não um assento do seu plano.</>,
          "O painel mostra o email e a senha temporária. Repasse os dois à pessoa: a senha só aparece ali uma vez.",
        ]}
        problemas={[
          {
            quando: "O sistema recusa porque a equipe já tem 50 pessoas ativas",
            fazer: "Esse é o limite da equipe do Empório. Desative na Equipe alguém que saiu da loja: a vaga volta na hora.",
          },
          {
            quando: "Alguém saiu da loja",
            fazer: "Na Equipe, clique em Desativar na linha da pessoa. Ela deixa de entrar, e a função, as lojas e as chaves ficam guardadas. Se ela voltar, clique em Reativar, embaixo, em Desativados.",
          },
          {
            quando: "“Escolha pelo menos uma loja.”",
            fazer: "Gestor, Vendedor e Caixa trabalham em lojas. Marque ao menos uma em Lojas.",
          },
          {
            quando: "Um gestor esqueceu o PIN de autorização, ou saiu da função",
            fazer: <>Na Equipe, o Dono e o Gerente geral clicam em <strong>Apagar PIN</strong> na linha da pessoa. Quem tem PIN ganha a marca <strong>PIN</strong>. O gestor cadastra um novo em Configurações &gt; Minha senha. O PIN do Dono só ele troca.</>,
          },
          {
            quando: "Um Vendedor de confiança precisa fazer mais",
            fazer: "Ligue a permissão extra dele na Equipe, ou promova a Gestor. Subir e descer de função é livre. Quem volta a Vendedor volta com as permissões extras desligadas.",
          },
        ]}
      >
        <Figura id="equipe-lista" />
        <Figura id="equipe-cadastrar" />
        <Chamada tipo="saiba">
          <p>
            Toda a equipe, o Gerente geral inclusive, vê só o Meu Empório e o necessário. Ninguém da equipe enxerga a
            fazenda, o Financeiro nem a Lista de Compra. Quem precisa da fazenda ganha outra conta, em Configurações &gt;
            Usuários.
          </p>
        </Chamada>
      </Tarefa>
  
      <Subtitulo>A função Caixa</Subtitulo>
      <Tarefa
        paraQueServe="Pôr no balcão uma pessoa que só recebe do cliente e cuida do caixa, sem mexer no estoque nem no preço."
        passos={[
          <>Em <strong>Cadastrar pessoa</strong>, escolha a Função <strong>Caixa</strong> e marque as lojas dele.</>,
          "O Caixa vende, fatura orçamento pelo número, recebe fiado, vê as vendas de hoje e abre, faz sangria e encerra o caixa.",
          "Em cada venda, ele pode escolher o vendedor que atendeu o cliente, ou deixar sem vendedor. O Caixa nunca aparece como vendedor.",
          "Ele não abre Produtos, Estoque, Compras, Transferências, Lojas, a lista de Orçamentos, A pagar nem Estatísticas, e não tem Início: o Meu Empório dele abre em Vender. Não devolve, não troca e não cancela venda.",
        ]}
      >
        <Figura id="equipe-caixa" />
        <Chamada tipo="atencao">
          <p>
            Basta uma pessoa ativa com a função Caixa ligada a uma loja para mudar a regra do turno nela. A partir daí, só
            quem abriu o caixa ou o Gestor da loja faz sangria e encerra aquele turno. Na loja sem ninguém com a função
            Caixa, qualquer pessoa da loja abre, faz sangria e encerra.
          </p>
        </Chamada>
        <p>
          O dia a dia do Caixa está em <Link className="underline" href={`${B}/caixa-papel`}>Sou Caixa</Link>.
        </p>
      </Tarefa>

      <Subtitulo>O PIN de autorização do gestor</Subtitulo>
      <Tarefa
        paraQueServe="Deixar o gestor liberar, no balcão, um desconto acima do limite da loja: o gestor digita o PIN na tela do balcão, com ele presente. Cada gestor tem o seu PIN, que é pessoal e não deve ser ditado ao vendedor."
        passos={[
          <>Quem tem PIN são o <strong>Gestor</strong>, o <strong>Gerente geral</strong> e o <strong>Dono</strong>. Cada um abre <strong>Configurações</strong> &gt; <strong>Minha senha</strong>.</>,
          <>Em <strong>PIN de autorização do Empório</strong>, clique em <strong>Cadastrar PIN</strong>, digite de 4 a 6 números, repita para confirmar e informe a senha de entrada. O PIN não é a senha de entrada, e a tela nunca o mostra.</>,
          <>Para trocar, clique em <strong>Trocar PIN</strong>. Para apagar o PIN de alguém, o Dono e o Gerente geral abrem a <strong>Equipe</strong> e clicam em <strong>Apagar PIN</strong> na linha da pessoa. Quem tem PIN ganha a marca <strong>PIN</strong>.</>,
        ]}
        problemas={[
          {
            quando: "“O PIN deve ter de 4 a 6 números.”",
            fazer: "Use só números, de 4 a 6. Letras e símbolos não valem.",
          },
          {
            quando: "No balcão aparece “Nenhum gestor desta loja tem PIN cadastrado.”",
            fazer: "Peça ao gestor da loja que cadastre o PIN em Configurações > Minha senha.",
          },
        ]}
      >
        <Chamada tipo="saiba">
          <p>
            O gestor da loja que está vendendo não precisa de PIN: o desconto dele já vale. O PIN serve para o Vendedor
            e o Caixa pedirem a autorização de outro gestor. Quem digita o PIN é o gestor, nunca o vendedor.
          </p>
        </Chamada>
      </Tarefa>
    </div>
  );
}

export function ParteDeProdutos() {
  return (
    <div className="space-y-2">
      <Tarefa
        paraQueServe="Cadastrar o que a loja vende, do jeito que o balcão fala: saca, fardo, quilo, litro, metro ou unidade."
        passos={[
          <>Abra <strong>Meu Empório</strong>, <strong>Estoque</strong> e <strong>Produtos</strong>. Clique para criar um produto novo.</>,
          "Digite o nome do jeito que o balcão chama.",
          <>Em <strong>Tipo</strong>, escolha <strong>Venda</strong> (aparece no Vender), <strong>Matéria-prima</strong> (tem estoque e custo, não se vende) ou <strong>Uso e consumo</strong> (material da loja). Veja <Link className="underline" href={`${B}/tipo-de-produto`}>Tipo de produto e material de uso e consumo</Link>.</>,
          <>Em <strong>Unidade-base</strong>, escolha como o estoque é contado: <strong>Quilo</strong>, <strong>Litro</strong>, <strong>Metro</strong>, <strong>Unidade</strong>, <strong>Saca</strong> ou <strong>Fardo</strong>.</>,
          "Use Metro para o que se vende por medida: o estoque e o custo ficam em metros.",
          "Se for saca ou fardo, informe o conteúdo: quantos quilos, litros ou unidades cabem em uma. Exemplo: saca de 30 kg. Quilo, litro e metro não têm conteúdo.",
          "Preencha marca, fabricante, código interno e espécie (cão, gato, bovino e outras). Isso ajuda a separar produtos parecidos e a achar no balcão.",
          <>Em <strong>Lojas deste produto</strong>, deixe em <strong>Todas as lojas</strong> ou escolha <strong>Só estas</strong>. Para vários produtos de uma vez, na tela <strong>Produtos</strong>, marque os produtos e clique em <strong>Definir lojas</strong>.</>,
          "Salve e abra o produto para cadastrar as apresentações e o preço.",
        ]}
        problemas={[
          {
            quando: "O código interno é recusado",
            fazer: "Já existe outro produto com esse código. Ele precisa ser único na conta. Mude o código ou deixe em branco.",
          },
          {
            quando: "O conteúdo da saca ou do fardo está vazio",
            fazer: "Ele é obrigatório para saca e fardo, porque é com ele que o sistema sabe quanto pesa cada uma.",
          },
        ]}
      >
        <Figura id="produto-novo" />
        <p className="text-texto">
          As categorias de produto têm tela própria, no botão <strong>Categorias</strong>, em <strong>Produtos</strong>{" "}
          (veja <strong>Categorias de produto</strong>, logo abaixo).
        </p>
        <p className="text-texto">
          Máquina ou implemento usado não se cadastra aqui: tem ficha própria, em{" "}
          <Link className="underline" href={`${B}/maquinas-usadas`}>Gestão de Máquinas</Link>.
        </p>
        <Chamada tipo="saiba">
          <p>
            O fornecedor de quem você compra é cadastrado em{" "}
            <Link className="underline" href={`${B}/fornecedores`}>Fornecedores</Link>, dentro do Meu Empório, e escolhido
            na compra. O CNPJ dele pode ter letras: o sistema aceita o CNPJ alfanumérico da Receita, com 12 posições de
            número ou letra e 2 dígitos no fim. Se for recusado, a frase é “CNPJ inválido. Confira os 14 caracteres.”
          </p>
        </Chamada>
        <Chamada tipo="saiba">
          <p>
            Nem tudo o que a loja compra é vendido. No produto usado na produção ou na reforma de máquina, escolha o
            tipo <strong>Matéria-prima</strong>, e marque <strong>Só para compra</strong> na embalagem que só entra na
            compra. Exemplo: a etiqueta 6181 vem na <strong>Caixa com 600</strong>, que você marca como só para compra, e
            é usada na Composição da saca. A caixa aparece em Compras e na entrada de nota, e some do Vender, do
            orçamento e das etiquetas de preço. A lista de Produtos mostra a marca <strong>Matéria-prima</strong>, e a
            ficha mostra <strong>Só para compra</strong> na embalagem.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="categorias">Categorias de produto</Subtitulo>
      <Tarefa
        paraQueServe="Criar, renomear, arquivar e reativar as categorias dos produtos. Quem faz é quem cadastra produto."
        passos={[
          <>Em <strong>Produtos</strong>, clique em <strong>Categorias</strong>. As categorias valem para a conta inteira: são as mesmas do Estoque da fazenda e da Lista de compra.</>,
          <>Para criar, clique em <strong>Nova categoria</strong>, digite o nome e salve.</>,
          <>Para mudar o nome, clique em <strong>Renomear</strong>, na linha da categoria.</>,
          <>Para tirar das escolhas, clique em <strong>Arquivar</strong> e confirme. Os produtos que a usam continuam com ela. Categoria não se apaga.</>,
          <>Para trazer de volta, clique em <strong>Mostrar arquivadas</strong> e em <strong>Reativar</strong>.</>,
        ]}
        problemas={[
          {
            quando: "“Já existe uma categoria arquivada com esse nome. Reative a que existe.”",
            fazer: "Clique em Mostrar arquivadas e reative a que existe, em vez de criar outra.",
          },
          {
            quando: "Uma categoria não tem o botão Arquivar",
            fazer: "É a categoria de máquinas, que o sistema usa. Ela pode ser renomeada, mas não arquivada.",
          },
        ]}
      />

      <Subtitulo>Saca fechada e granel</Subtitulo>
      <Tarefa
        paraQueServe="Vender a saca inteira e também uma parte dela (um quilo, 300 g), cada uma com o seu preço."
        passos={[
          "Para o produto que você vende fracionado, use o quilo (ou o litro) como Unidade-base. A saca vira uma embalagem fechada, com o seu tamanho: por exemplo, Saca 40 kg.",
          "Abra o produto e vá em Apresentações.",
          "Crie a apresentação da saca fechada (a embalagem lacrada), informando o conteúdo: 40 kg, por exemplo.",
          "Crie as frações, informando quanto cada uma vale em quilo: Quilo vale 1 kg, 300 g vale 0,3 kg.",
          "Dê um preço a cada uma, em cada loja. O quilo costuma custar mais que a saca fechada, e isso é permitido.",
        ]}
        problemas={[
          {
            quando: "A fração é recusada: “Esse produto conta o estoque em sacas, e 1 kg não divide a saca de 15 kg em partes exatas. Para vender a granel, converta o produto para quilo.”",
            fazer: <>O produto ainda conta o estoque em sacas, e a fração não fecha em três casas depois da vírgula. Em vez de procurar outra medida, converta o produto para quilo, como mostra a próxima seção. Já em quilo, qualquer fração vale: 300 g, 500 g, 1 kg.</>,
          },
        ]}
      >
        <Figura id="produto-apresentacoes" />
        <Animacao id="produto-fracao-gramas" />
        <Chamada tipo="saiba">
          <p>
            Quando você vende no quilo e não sobrou saca aberta, a saca fechada é aberta sozinha, de qualquer peso. A
            sobra fica como avulso, pronta para a próxima venda. No estoque você vê as sacas fechadas e o resto em quilo.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Converter o produto de saca para quilo</Subtitulo>
      <Tarefa
        paraQueServe="Passar um produto que hoje conta o estoque em sacas para o quilo, sem perder o saldo, o custo nem o histórico. É do Dono."
        passos={[
          <>Abra o produto que está em saca ou fardo e clique em <strong>Converter para quilo</strong> (ou <strong>Converter para litro</strong>, conforme o produto).</>,
          "A prévia mostra, em cada loja, o saldo e o custo antes e depois. O sistema multiplica o saldo pelo conteúdo da saca e divide o custo pelo mesmo número.",
          <>Confira as <strong>formas de venda</strong>: a marca <strong>confira</strong> aponta a fração que não fecha e precisa de ajuste.</>,
          <>Clique em <strong>Converter</strong>. O produto passa a ser contado em quilo, e o histórico continua inteiro.</>,
        ]}
        problemas={[
          {
            quando: "Quero voltar o produto para saca",
            fazer: "Não tem volta. Por isso a prévia vem antes: leia com calma e converta um produto de cada vez.",
          },
          {
            quando: "A tela diz que o produto mudou de unidade",
            fazer: "Alguém converteu o produto enquanto a sua tela estava aberta. Abra o produto de novo e siga com a tela atualizada.",
          },
        ]}
      >
        <Animacao id="produto-converter-quilo" />
        <Chamada tipo="atencao">
          <p>
            Quem só vende a saca fechada não precisa converter: o produto pode seguir em saca. Converta quando a loja vender
            em quilo ou em fração.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Saca com dois nomes: a mesma saca</Subtitulo>
      <p className="text-texto">
        Duas embalagens fechadas do mesmo tamanho, como <strong>Saca 40 kg</strong> e <strong>ATACADO</strong>, são a mesma
        saca no estoque. Só o preço muda de uma para a outra. O estoque mostra uma linha só, vender em qualquer uma tira
        da mesma conta, e a contagem pede um campo por tamanho. Veja em{" "}
        <Link className="underline" href={`${B}/estoque`}>Estoque</Link>.
      </p>

      <Subtitulo>Código de barras</Subtitulo>
      <Tarefa
        paraQueServe="Deixar cada apresentação pronta para o leitor de código de barras no balcão e para a etiqueta da prateleira."
        passos={[
          <>Abra o produto e, em <strong>Apresentações</strong>, clique em <strong>Editar</strong> na apresentação (ou crie uma nova).</>,
          <>Em <strong>Código de barras</strong>, digite o número que vem na embalagem (8 ou 13 números). Com o leitor ligado, basta ler a embalagem com o cursor no campo.</>,
          <>Se o produto não tem código de fábrica (granel, ensacado na loja), clique em <strong>Gerar código</strong>. O sistema preenche um número que começa com 20, só da sua loja.</>,
          <>Clique em <strong>Salvar</strong>. Para trocar um código provisório pelo correto, edite de novo e troque o número. Para tirar o código, apague o campo e salve.</>,
        ]}
        problemas={[
          {
            quando: "“O código de barras não confere: verifique os números.”",
            fazer: "Algum número foi digitado errado: o último número do código confere os outros. Copie de novo da embalagem.",
          },
          {
            quando: "“Este código já está em ...”",
            fazer: "Outra apresentação já usa esse código; a frase diz qual. Um código vale para uma apresentação só, para o leitor não ficar em dúvida. Tire o código da outra ou confira a embalagem.",
          },
        ]}
      >
        <Chamada tipo="saiba">
          <p>
            Cada apresentação tem o seu código: a Saca 25 kg e o Quilo do mesmo produto têm códigos diferentes, e o leitor
            põe na venda exatamente a que foi lida.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Etiquetas da prateleira</Subtitulo>
      <Tarefa
        paraQueServe="Imprimir etiquetas com nome, apresentação, preço da loja e código de barras, na folha A4 de etiquetas adesivas ou na impressora térmica de rolo."
        passos={[
          <>Abra <strong>Produtos</strong> e clique em <strong>Etiquetas</strong>.</>,
          <>Escolha a <strong>Loja</strong> (o preço é o dela) e o <strong>Formato</strong>: <strong>Folha A4</strong> ou <strong>Rolo</strong>.</>,
          <>Marque as apresentações e diga quantas <strong>cópias</strong> de cada uma. <strong>Selecionar todas</strong> marca a lista inteira.</>,
          <>Na folha A4 já usada pela metade, diga em <strong>Começar na etiqueta nº</strong> qual é a primeira livre.</>,
          <>Clique em <strong>Imprimir etiquetas</strong>. Na janela de impressão, escolha a impressora e deixe a escala em 100%.</>,
        ]}
        problemas={[
          {
            quando: "A apresentação aparece com “sem preço” e não dá para marcar",
            fazer: <>Ela não tem preço nesta loja. Cadastre o preço em <Link className="underline" href={`${B}/preco`}>Preço por loja</Link>.</>,
          },
          {
            quando: "A etiqueta sai sem as barras",
            fazer: "A apresentação está “sem código”. Cadastre ou gere o código dela, como na seção acima.",
          },
          {
            quando: "A impressão não bate com a folha ou com o rolo",
            fazer: <>Ajuste as medidas em <Link className="underline" href={`${B}/configuracoes`}>Configurações</Link>, seção Balcão e etiquetas, e confira se a escala da impressão está em 100%.</>,
          },
        ]}
      />
    </div>
  );
}

export function ParteDeTipoDeProduto() {
  return (
    <div className="space-y-2">
      <Tarefa
        paraQueServe="Separar o que a loja vende, o que entra na produção e o material que a loja gasta, como papel e produto de limpeza."
        passos={[
          <><strong>Venda</strong>: aparece no Vender, no orçamento e nas etiquetas de preço. É o tipo que já vem marcado.</>,
          <><strong>Matéria-prima</strong>: tem estoque e custo, e não se vende. É o que entra na produção ou vira peça na reforma de máquina. A embalagem que acompanha a venda, contada pela regra Vendeu, Pagou (sacola, copo, saco), também é Matéria-prima.</>,
          <><strong>Uso e consumo</strong>: material da loja. Tem só quantidade, sem preço e sem custo.</>,
          <>Na tela <strong>Produtos</strong>, o filtro <strong>Tipo</strong> mostra um tipo por vez, e a lista marca o que é Matéria-prima e o que é Uso e consumo.</>,
        ]}
        problemas={[
          {
            quando: "Não acho o material no Vender, no orçamento, nas etiquetas, em Compras, em Transferências ou na Lista de compra",
            fazer: "É assim mesmo: o material de uso e consumo não aparece nesses lugares. Ele entra pela nota ou pelo estoque.",
          },
          {
            quando: "“Este produto já teve venda, compra ou nota e não pode virar Uso e consumo.”",
            fazer: "Não tem volta. A mesma frase aparece quando o produto já passou por orçamento, transferência, produção ou perda, ou tem composição própria. Renomeie o produto antigo, arquive e cadastre o material como produto novo.",
          },
          {
            quando: "“Este produto tem preço de venda, composição ou regra de venda.”",
            fazer: "Aqui dá para resolver. Tire o preço de venda, tire o produto da composição de outro produto ou arquive a regra Vendeu, Pagou. Depois mude o tipo de novo.",
          },
          {
            quando: "Não consigo tirar o produto de Uso e consumo",
            fazer: "Só dá enquanto ele não tem nenhuma entrada ou saída de estoque nem nota ligada. Depois disso, arquive e cadastre outro produto.",
          },
        ]}
      />

      <Subtitulo>Cadastrar o material</Subtitulo>
      <Tarefa
        paraQueServe="Criar o material uma vez, para saber quanto a loja tem guardado e quanto gastou com ele. Faz quem cadastra produto."
        passos={[
          <>Em <strong>Produtos</strong>, clique em <strong>Novo produto</strong> e digite o nome e a categoria.</>,
          <>Em <strong>Tipo</strong>, marque <strong>Uso e consumo</strong>. Os campos que só servem à venda somem.</>,
          <>Escolha a <strong>Unidade-base</strong>, que é como você conta o material, e clique em <strong>Cadastrar</strong>.</>,
          <>Se o material vem em caixa ou pacote, abra o produto e cadastre a embalagem em <strong>Apresentações</strong>. Ela serve para a nota converter a quantidade: uma caixa com 10 entra como 10 no estoque.</>,
        ]}
        problemas={[
          {
            quando: "Quem lança a nota descobre que o material não existe",
            fazer: <>Dentro do item da nota, clique em <strong>Criar material</strong>. Ele já nasce como Uso e consumo.</>,
          },
        ]}
      />

      <Subtitulo id="material-pela-nota">Entrada do material pela nota</Subtitulo>
      <Tarefa
        paraQueServe="Dar entrada no estoque do material junto com a nota. As contas, o centro de custo e o valor continuam iguais."
        passos={[
          <>Ao lançar a NF-e, escolha o destino <strong>Uso e consumo</strong> no item e marque no campo <strong>Produto</strong> se é <strong>Tributado</strong> ou <strong>ST</strong>, como sempre.</>,
          <>No campo <strong>Material</strong>, escolha o material. É opcional: com o material, a quantidade entra no estoque ao lançar.</>,
          <>Se ele vem em caixa ou pacote, escolha a <strong>Embalagem</strong>.</>,
          <>Clique em <strong>Lançar nota</strong>. A quantidade entra no estoque da loja na hora. Em nota com mercadoria e material juntos, desmarcar <strong>A mercadoria já chegou?</strong> segura só a mercadoria: o material entra do mesmo jeito.</>,
          "Na próxima nota do mesmo fornecedor, o mesmo item já vem com o material e a embalagem preenchidos. Confira antes de lançar.",
        ]}
        problemas={[
          {
            quando: "Não quero controlar o estoque deste item",
            fazer: "Deixe em Sem material. A linha é lançada como sempre e não mexe no estoque.",
          },
          {
            quando: "O campo Material não aparece",
            fazer: "Ele só existe na linha Uso e consumo de uma NF-e. Em Outra despesa, no CT-e e na NFS-e não tem.",
          },
          {
            quando: "A tela diz que o material só aceita quantidade inteira",
            fazer: "Escolha outra embalagem, que transforme a quantidade da nota em número inteiro.",
          },
          {
            quando: "O material que eu tinha escolhido sumiu",
            fazer: "Trocar o destino da linha de Uso e consumo para outro, ou usar Aplicar a todos os itens trocando esse destino, limpa o material (ou o produto) escolhido. Escolha de novo.",
          },
          {
            quando: "Lancei o material errado",
            fazer: "Use Corrigir lançamento na nota. Corrigir o lançamento ou voltar a nota para pendente desfaz a entrada no estoque junto, mesmo que o saldo fique negativo: uma contagem acerta.",
          },
        ]}
      >
        <Figura id="nota-lancar-material" />
        <Chamada tipo="atencao">
          <p>
            O gasto aparece no resultado <strong>quando a nota é lançada</strong>. Usar o material depois não gasta de
            novo: <strong>Registrar uso</strong> mexe só na quantidade.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Registrar o uso e contar</Subtitulo>
      <Tarefa
        paraQueServe="Baixar do estoque o material que a loja gastou, estragou ou perdeu."
        passos={[
          <>Em <strong>Produtos</strong>, abra o material. No cartão da loja, clique em <strong>Registrar uso</strong>.</>,
          <>Digite a <strong>Quantidade</strong> na unidade-base. Em <strong>Observação</strong>, escreva se quiser, por exemplo que estragou. Clique em <strong>Registrar</strong>.</>,
          <>Quem pode contar também baixa o material pela contagem: clique em <strong>Contar estoque</strong>, digite o que existe de verdade e o motivo, e clique em <strong>Gravar contagem</strong>. O que faltar entra como uso. O que sobrar aumenta o saldo.</>,
        ]}
        problemas={[
          {
            quando: "O uso é recusado por falta de saldo",
            fazer: "Não dá para usar mais do que existe. Se o saldo está errado, conte o estoque, ou peça a quem tem o botão Contar estoque. Outra saída é o Dono liberar o estoque negativo.",
          },
          {
            quando: "Não vejo Registrar perda no material",
            fazer: "O material não tem perda, porque o gasto já entrou na compra. Use Registrar uso e escreva na observação o que aconteceu.",
          },
        ]}
      >
        <Chamada tipo="atencao">
          <p>
            <strong>Registrar uso:</strong> Dono, Gerente geral e Gestor (na loja dele). Vendedor e Administrativo só com
            a chave <strong>Registrar uso de material</strong>. Caixa, Financeiro e Fiscal não.
          </p>
          <p>
            <strong>Contar estoque:</strong> Dono, Gerente geral e Gestor (na loja dele). Vendedor e Administrativo só com
            a chave <strong>Fazer contagem de estoque</strong>. Quem só tem a chave do uso não vê este botão.
          </p>
          <p>
            As chaves vêm desmarcadas. O Dono ou o Gerente geral marcam em <strong>Equipe</strong>, nas{" "}
            <strong>Chaves</strong> da pessoa.
          </p>
        </Chamada>
        <Figura id="material-ficha" />
      </Tarefa>

      <Subtitulo>Ver o saldo e quanto se gastou</Subtitulo>
      <Tarefa
        paraQueServe="Saber quanto tem de cada material e quanto a loja gastou com ele."
        passos={[
          <>O saldo dos materiais fica em <strong>Estoque</strong>, na aba <strong>Uso e consumo</strong>, sem custo e sem valor em dinheiro. A marca <strong>Abaixo do mínimo</strong> avisa o que está acabando: o material não aparece em Precisa repor.</>,
          <>O mínimo se define na ficha do material, no botão <strong>Limites</strong> do cartão da loja. Quem pode: o Gestor da loja, o Gerente geral e o Dono.</>,
          <>Quanto se gastou fica na ficha do material, em <strong>Compras deste material</strong>: as notas dos últimos 12 meses, com data, fornecedor, quantidade e valor, e o total. Só aparecem as notas em que o material foi escolhido.</>,
          "Esse quadro é do Dono, do Gerente geral, do Financeiro, do Fiscal, do Administrativo e do Gestor da loja. O Vendedor e o Caixa não o veem.",
        ]}
      >
        <Figura id="estoque-uso-e-consumo" />
      </Tarefa>

      <Subtitulo>Material sem nota, brinde ou que já estava na loja</Subtitulo>
      <Tarefa
        paraQueServe="Pôr no estoque o material que não entrou por nota."
        passos={[
          <>Na primeira vez, abra o material e, no cartão da loja, clique em <strong>Estoque inicial</strong>. Informe só a quantidade: o material não tem custo.</>,
          <>O <strong>Estoque inicial</strong> vale uma vez por produto e loja. Depois disso, use <strong>Contar estoque</strong> e digite o total que existe.</>,
          <>Brinde não entra pela nota: a <strong>Bonificação</strong> não aceita material. Ponha a quantidade pelo <strong>Estoque inicial</strong> ou pelo <strong>Contar estoque</strong>.</>,
          <>O Vendedor e o Administrativo precisam da chave <strong>Informar estoque inicial</strong> para o <strong>Estoque inicial</strong>, e da chave <strong>Fazer contagem de estoque</strong> para o <strong>Contar estoque</strong>.</>,
          <>Se a loja pagou por ele sem nota eletrônica, lance a conta em <Link className="underline" href={`${B}/a-pagar`}>A pagar</Link>, como sempre. A conta não mexe no estoque.</>,
        ]}
      />
    </div>
  );
}

export function ParteDePreco() {
  return (
    <Tarefa
      paraQueServe="Dar a cada loja o seu preço, sem uma loja mexer no preço da outra."
      passos={[
        "Abra o produto e vá em Preço por loja. Cada linha é uma apresentação numa loja.",
        <>
          A coluna <strong>Custo</strong> mostra um custo só por produto e loja. Enquanto há estoque, é o custo médio
          das compras. Sem estoque, é o da última compra, e a linha diz <strong>sem estoque: última compra</strong>.
          Sem nenhuma compra, vale o custo de referência: em <strong>Dados comerciais</strong>, o campo{" "}
          <strong>Custo por</strong> e a unidade-base (por exemplo, <strong>Custo por saca (R$)</strong>). Sem nada
          disso, a linha diz <strong>sem custo</strong> e o <strong>Sugerido</strong> fica com &quot;-&quot;.
        </>,
        "O Sugerido parte do custo: soma as Despesas e, sobre esse valor, o Lucro da linha.",
        <>
          Linha sem preço: clique em <strong>Aplicar sugerido</strong> para gravar o sugerido como preço. Para digitar
          o seu, clique em <strong>Editar</strong> na linha.
        </>,
        "O preço da linha é o da tabela da loja. Na venda, o vendedor pode subir o preço de um item (acréscimo); para vender por menos, só com desconto, dentro do limite da loja.",
        "Quando o custo muda, o Sugerido muda junto e o Preço fica como está. A tela não avisa: confira a coluna Sugerido e, se quiser, troque o preço em Editar, linha por linha.",
      ]}
      problemas={[
        {
          quando: "A apresentação aparece sem preço numa loja",
          fazer: "Ela fica sem preço até alguém definir, e o balcão não tem preço para vender. Enquanto não houver preço na loja, o produto não vende: o balcão diz “Cadastre o preço ... nesta loja antes de vender.” Defina o preço aqui, em Editar na linha, ou clique em Aplicar sugerido.",
        },
        {
          quando: "Quero dar um brinde, um item que sai de graça junto com uma venda",
          fazer: "Cadastre uma apresentação do produto com o preço R$ 0,00 na loja (por exemplo, uma chamada BONUS). No balcão ela sai como Brinde, na tela e no papel. O estoque baixa e o custo do brinde entra no custo da venda. O brinde acompanha uma venda: não dá para vender só brinde. Dar de graça um item que tem preço não é brinde, é desconto de 100%, e pede o PIN do gestor.",
        },
        {
          quando: "O preço não mudou depois que o custo subiu",
          fazer: "É de propósito. O preço cadastrado nunca muda sozinho. Para usar o novo sugerido, clique em Editar na linha e digite o valor.",
        },
        {
          quando: "A coluna Custo diz sem custo",
          fazer: "O produto nunca foi comprado e não tem custo de referência. Lance a compra ou, em Dados comerciais, clique em Editar e preencha o campo Custo por, com a unidade-base do produto.",
        },
      ]}
    >
      <Figura id="produto-preco-por-loja" />
    </Tarefa>
  );
}

export function ParteDeCompras() {
  return (
    <Tarefa
      paraQueServe="Lançar o que você comprou, guardar o custo e dar entrada no estoque quando a mercadoria chegar."
      passos={[
        <>Abra <strong>Meu Empório</strong> e, no grupo <strong>Compras</strong>, clique em <strong>Compras</strong>. Clique em <strong>Compra sem nota</strong>.</>,
        <>Tem na mão a nota fiscal com a chave de acesso (44 números)? Então não é aqui: use <strong>Bipar nota</strong> ou <strong>Lançar nota impressa</strong>, que guardam a chave, o CFOP e o NCM. Se você não vê <strong>Lançar nota impressa</strong>, peça ao escritório para lançar a nota. Veja <Link className="underline" href={`${B}/notas-recebidas#lancar-nota-impressa`}>Lançar a nota impressa</Link>. Nota de serviço entra em Notas recebidas, por Importar XML ou Bipar nota.</>,
        <>Escolha a loja e, se quiser, clique em <strong>Escolher fornecedor</strong> e busque pelo nome, pelo CPF ou CNPJ, ou por um pedaço do telefone. Os fornecedores vêm de <Link className="underline" href={`${B}/fornecedores`}>Fornecedores</Link>.</>,
        "Adicione cada item: produto, quantidade e o valor total do item (não o valor de uma unidade).",
        "Informe o frete, se houver. Ele é dividido entre os itens pelo valor de cada um.",
        "Diga como pagou: à vista, a prazo ou parcelado (com entrada, se tiver). Na compra de uma propriedade do dono, a forma de pagamento some: entra só o custo, sem conta a pagar.",
        <>Se pagou alguma parte na hora (à vista ou a entrada), diga <strong>De onde saiu o dinheiro</strong>: a <strong>Gaveta da loja</strong> (precisa de um caixa com turno aberto na loja; se houver mais de um aberto, escolha qual) ou uma <strong>conta bancária</strong>. O dinheiro sai de lá na hora, e o saldo cai. A parte a prazo vira conta a pagar, que o Financeiro paga depois, em Financeiro &gt; <Link className="underline" href={`${B}/a-pagar#contas`}>A pagar</Link>.</>,
        "Marque se a mercadoria já chegou. Se não chegou, a conta a pagar nasce hoje e o estoque só entra quando você receber.",
        <>Quando a mercadoria chegar, abra a compra e clique em <strong>Receber</strong>. Se a compra veio de uma nota importada, é mais rápido clicar em <strong>Bipar nota</strong> e bipar o código de barras da nota impressa: veja <Link className="underline" href={`${B}/notas-recebidas#bipar-na-loja`}>Notas recebidas (XML)</Link>.</>,
      ]}
      problemas={[
        {
          quando: "“Diga de onde saiu o dinheiro: a gaveta da loja ou uma conta.”",
          fazer: "Compra à vista precisa dizer de onde saiu o dinheiro. O Vendedor só enxerga a gaveta; para sair de uma conta bancária, peça ao Gestor ou ao Financeiro.",
        },
        {
          quando: "Você esqueceu de lançar a nota de ontem",
          fazer: "Lance como compra a prazo, com o vencimento de ontem. Ela entra já vencida nas contas a pagar, e o Financeiro paga de onde o dinheiro realmente saiu. Não lance à vista com data antiga: o dinheiro sairia do caixa de hoje.",
        },
        {
          quando: "Você lançou errado",
          fazer: "Cancele a compra, desde que nenhuma parcela tenha sido paga. O sistema desfaz a conta a pagar e, se o estoque já entrou, tira também. Nada é apagado: fica no Histórico.",
        },
        {
          quando: "Você tem o XML da nota do fornecedor",
          fazer: <>Não digite a compra: importe o XML e lance a nota. Sem o XML, dá para <Link className="underline" href={`${B}/notas-recebidas#lancar-nota-impressa`}>lançar a nota impressa</Link>. O passo a passo, inclusive o que fazer quando o Tibé recusa um XML baixado de site, está em <Link className="underline" href={`${B}/notas-recebidas#xml-sem-assinatura`}>XML sem a assinatura do fornecedor</Link> e em <Link className="underline" href={`${B}/notas-recebidas`}>Notas recebidas (XML)</Link>.</>,
        },
        {
          quando: "O fornecedor é produtor rural e a nota é impressa ou nem existe nota",
          fazer: <>Não há XML para importar. Se a nota impressa tem chave de acesso (44 números), como a nota avulsa do produtor, siga <Link className="underline" href={`${B}/notas-recebidas#lancar-nota-impressa`}>Lançar a nota impressa</Link>. Sem nota, ou com nota sem chave, lance em <strong>Compras</strong>, <strong>Compra sem nota</strong>, como nos passos acima.</>,
        },
        {
          quando: "Lancei a compra errada",
          fazer: <>Na lista de Compras, clique em <strong>Cancelar</strong> e escreva o motivo. A conta a pagar é cancelada e a entrada no estoque é desfeita. Se a compra foi paga na hora (à vista ou com entrada), o painel mostra o <strong>Dinheiro que volta</strong> e para onde. O que foi pago depois, pelo A pagar, precisa ser <Link className="underline" href={`${B}/a-pagar#estornar`}>estornado</Link> antes. Se só o pagamento está errado, não cancele: estorne, e a conta volta para o A pagar. Compra antiga, de antes de o Tibé perguntar de onde saiu o dinheiro, não se cancela se foi paga na hora.</>,
        },
        {
          quando: "Chegou só parte da mercadoria",
          fazer: "O recebimento é do pedido inteiro. Receba quando chegar tudo, ou cancele e lance de novo só com o que veio.",
        },
      ]}
    >
      <Figura id="compra-nova" />
      <Figura id="compra-receber" />
      <p className="text-texto">
        Máquina usada se compra pela ficha dela, em <Link className="underline" href={`${B}/maquinas-usadas#cadastrar`}>Gestão de Máquinas</Link>.
      </p>
      <Chamada tipo="dica">
        <p>O custo de cada compra alimenta o custo médio. É ele que faz o resultado da loja ser verdadeiro.</p>
      </Chamada>
      <Chamada tipo="dica">
        <p>
          Enquanto há estoque, cada compra entra na média. Quando o estoque zera, a média recomeça: a próxima compra
          vira o custo do produto. Se o produto acabou na prateleira mas o sistema ainda mostra saldo, faça a contagem
          antes de lançar a compra, senão o custo novo se mistura com o saldo que não existe.
        </p>
        <p>
          A compra feita hoje entra no estoque na hora em que você a lança. Por isso a ordem certa fica no histórico:
          a contagem antes e a compra depois.
        </p>
      </Chamada>
    </Tarefa>
  );
}

export function ParteDeNotasRecebidas() {
  return (
    <div className="space-y-2">
      <Subtitulo id="importar-o-xml">Importar o XML</Subtitulo>
      <Tarefa
        paraQueServe="Trazer para o Tibé a nota fiscal (NF-e) que o fornecedor mandou, sem digitar nada. O mesmo botão traz o CT-e (o frete) e a NFS-e (a nota de serviço). Quem importa e lança é o Dono, o Gerente geral ou o Financeiro."
        passos={[
          <>Abra <strong>Meu Empório</strong> e, no grupo <strong>Compras</strong>, clique em <strong>Notas recebidas</strong>. Também dá para chegar pela tela <strong>Compras</strong>, no botão <strong>Notas recebidas</strong>.</>,
          <>Clique em <strong>Importar XML</strong>, escolha o arquivo no campo <strong>Arquivo XML da nota</strong> (um .xml de até 1 MB) e clique em <strong>Importar</strong>. Dá para escolher vários arquivos de uma vez (até 100): com vários, o painel mostra o andamento e uma lista com o que aconteceu com cada um, sem abrir nota nenhuma. Lançar continua sendo nota por nota. O Tibé importa até 30 notas por pessoa a cada 10 minutos: num lote maior, o painel mostra a hora em que continua e segue sozinho, desde que fique aberto.</>,
          "Com um arquivo só, a nota abre na tela dela, como pendente. Nada foi criado ainda: nem compra, nem estoque, nem conta a pagar.",
          "Confira o fornecedor, a empresa, os itens e os totais. O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois. Na dúvida, consulte a chave no portal da NF-e (na nota de serviço, no portal nacional da NFS-e).",
        ]}
        problemas={[
          {
            quando: "O Tibé recusou: “o XML não traz a assinatura original do fornecedor”",
            fazer: "Sites que mostram a nota, como o FSist, guardam uma cópia refeita, sem a assinatura do fornecedor. O melhor caminho é pedir o XML ao fornecedor. Se você confia no arquivo, clique em Aceitar mesmo assim e confirme. A nota fica marcada como assinatura não oficial, e o Histórico guarda quem aceitou. Com vários arquivos, o botão Aceitar as N não oficiais aceita todos de uma vez, depois de você confirmar a lista; cada nota fica marcada e o Histórico guarda quem aceitou.",
          },
          {
            quando: "O Tibé recusou: “falta a assinatura da nota” (XML remontado por site de consulta)",
            fazer: <>Peça ao fornecedor o XML que ele enviou. Se você confia no arquivo, clique em <strong>Aceitar sem a assinatura</strong> e confirme: a nota entra como <strong>Não conferida</strong>. Veja <Link className="underline" href={`${B}/notas-recebidas#xml-sem-assinatura`}>XML sem a assinatura do fornecedor</Link>.</>,
          },
          {
            quando: "Parei a importação no meio, ou fechei a página",
            fazer: "As notas que já entraram ficam em Notas recebidas. Escolha só os arquivos que ficaram como Não enviada: reenviar os que já entraram gasta o limite de 30 notas a cada 10 minutos.",
          },
          {
            quando: "“Esta nota já foi recebida em …” ou “Esta nota já foi digitada à mão em …”",
            fazer: <>A nota já está no Tibé. Clique em <strong>Abrir a nota</strong>, que aparece embaixo do campo, e siga dali. Se foi digitada à mão, o XML não a troca: confira os valores com o DANFE (ou com a nota de serviço) antes de lançar. Numa nota <strong>Não conferida</strong>, essa recusa quer dizer que o arquivo que você enviou não é o XML original assinado: veja <Link className="underline" href={`${B}/notas-recebidas#trocar-pelo-original`}>Trocar a cópia pelo XML original</Link>.</>,
          },
          {
            quando: "“Esta nota é para o CNPJ ...” ou “para a empresa ..., que está arquivada”",
            fazer: <>O XML é de outra empresa ou de uma empresa arquivada. Veja <Link className="underline" href={`${B}/notas-recebidas#recusa-de-cnpj`}>Quando a recusa é de CNPJ</Link>.</>,
          },
          {
            quando: "O arquivo passa de 1 MB, ou não é .xml",
            fazer: "Uma nota fiscal tem bem menos que 1 MB. Escolha o arquivo .xml que veio de quem emitiu, e não o PDF.",
          },
        ]}
      >
        <Figura id="notas-recebidas" />
      </Tarefa>

      <Subtitulo id="xml-sem-assinatura">XML sem a assinatura do fornecedor (nota não conferida)</Subtitulo>
      <Tarefa
        paraQueServe="Aceitar o XML que um site de consulta remontou e que, por isso, não traz a assinatura do fornecedor. Quem aceita é quem importa e lança as notas. Um exemplo comum é a nota avulsa de produtor emitida pela Fazenda, que costuma circular nesse formato."
        passos={[
          <>Em <strong>Notas recebidas</strong>, clique em <strong>Importar XML</strong> e escolha o arquivo.</>,
          "O Tibé confere a chave, o protocolo da Receita, os valores e o destinatário. Quando só falta a assinatura, ele avisa que o XML foi remontado por um site de consulta e não consegue provar que o arquivo não foi alterado.",
          <>Se você confia no arquivo, clique em <strong>Aceitar sem a assinatura</strong> e confirme. Com vários arquivos, o botão é <strong>Aceitar as N não conferidas</strong> (N é a quantidade) e aceita todos de uma vez, depois de você ver a lista. Este aceite é separado do aceite das notas com assinatura não oficial: um não libera o outro.</>,
          <>A nota entra como pendente, com o selo <strong>Não conferida</strong> na lista e um aviso na ficha. O Histórico guarda quem aceitou. Depois, o caminho é o de qualquer nota: <strong>Lançar</strong>.</>,
        ]}
        problemas={[
          {
            quando: "Não aparece o botão de aceitar",
            fazer: "O arquivo foi recusado por outro motivo (por exemplo, falta o protocolo da Receita ou o CNPJ não é de uma empresa da conta). Leia a frase da recusa: ela diz o que falta.",
          },
          {
            quando: "Quero ter certeza de que a nota é verdadeira",
            fazer: <>Peça ao fornecedor o XML original e <Link className="underline" href={`${B}/notas-recebidas#trocar-pelo-original`}>troque a cópia por ele</Link>, ou consulte a chave no portal da NF-e e compare os valores. Uma nota não conferida lança como qualquer outra, mas a confiança é sua.</>,
          },
          {
            quando: "A nota tem o selo Assinatura não oficial, e não Não conferida",
            fazer: "É outro caso: o XML traz uma assinatura, mas que não é a do fornecedor. Quem aceitou também fica no Histórico.",
          },
        ]}
      />

      <Subtitulo id="trocar-pelo-original">Trocar a cópia pelo XML original</Subtitulo>
      <Tarefa
        paraQueServe="Quando o fornecedor manda o XML original de uma nota que entrou como Não conferida, o Tibé troca a cópia por ele. Não precisa descartar nem desfazer nada."
        passos={[
          <>Em <strong>Notas recebidas</strong>, clique em <strong>Importar XML</strong>, escolha o XML original da mesma nota e clique em <strong>Importar</strong>.</>,
          "Se o original bate com a cópia, o Tibé troca o arquivo, avisa “A cópia foi trocada pelo XML original. O lançamento não mudou.” e abre a ficha da nota.",
          <>O selo <strong>Não conferida</strong> sai. O lançamento, o estoque e a conta a pagar não mudam, mesmo que a nota já esteja lançada. A troca fica registrada no Histórico.</>,
          <>Com vários arquivos de uma vez, a linha da nota trocada diz <strong>Trocada pela original</strong>, com o link <strong>Abrir a nota</strong>.</>,
        ]}
        problemas={[
          {
            quando: "“O XML original não bate com a cópia guardada. A nota não foi trocada.”",
            fazer: <>Nada foi mudado. Clique em <strong>Abrir a nota</strong> e compare a nota guardada com o que o fornecedor mandou: fornecedor, valores, itens. Confirme com ele qual é o certo.</>,
          },
          {
            quando: "O original pede Aceitar mesmo assim (assinatura não oficial)",
            fazer: "Vale o mesmo aceite de sempre. Depois de aceitar, a troca é feita do mesmo jeito, e a nota fica marcada como Assinatura não oficial.",
          },
          {
            quando: "A nota foi digitada, e o Tibé recusa o XML com “Esta nota já foi digitada à mão em …”",
            fazer: "A troca vale só para a cópia que entrou como Não conferida. Nota digitada não é trocada.",
          },
        ]}
      />

      <Subtitulo id="lancar-nota-impressa">Lançar a nota impressa</Subtitulo>
      <Tarefa
        paraQueServe="Guardar uma nota que só existe no papel, digitando os dados do DANFE (a nota impressa). Serve quando o fornecedor não mandou o XML e ele não aparece em lugar nenhum. Quem digita é quem importa e lança as notas."
        passos={[
          <>Em <strong>Compras</strong> ou em <strong>Notas recebidas</strong>, clique em <strong>Lançar nota impressa</strong>.</>,
          <>No campo <strong>Chave de acesso</strong>, bipe o código de barras ou digite a chave (44 números). Nota de serviço (NFS-e) não se digita aqui: ela entra pelo XML ou pelo botão <strong>Bipar</strong>, em Notas recebidas. O painel mostra o que a chave diz: o CNPJ de quem emitiu, o número, a série, a UF e o mês.</>,
          <>Se a série for de 890 a 899, é uma nota avulsa. A chave dela traz o CNPJ da Fazenda, e não o de quem vendeu, então o painel pede <strong>CNPJ ou CPF de quem vendeu</strong>. Digite o que está impresso na nota.</>,
          <>Escolha a <strong>Empresa que recebeu</strong>. O fornecedor é achado pelo CNPJ; se ele ainda não existe, digite o <strong>Nome do fornecedor</strong> e ele nasce junto.</>,
          <>Preencha a <strong>Data de emissão</strong> (o mês e o ano batem com os da chave) e, se quiser, a <strong>Natureza da operação</strong>.</>,
          <>Em <strong>Itens</strong>, digite cada item como está impresso, com o CFOP e, se quiser, o NCM. Depois preencha, se houver, <strong>Frete (R$)</strong>, <strong>Desconto (R$)</strong> e <strong>Outras despesas (R$)</strong>.</>,
          <>Digite o <strong>Total impresso na nota (para conferir)</strong>: o Tibé compara com a soma que ele fez e recusa se não bater. Se a nota for a prazo, preencha as <strong>Parcelas (duplicatas)</strong>.</>,
          <>Se quiser, preencha o bloco <strong>Transporte e anotação</strong> (veja a seção abaixo). Nenhum campo dele é obrigatório. Clique em <strong>Guardar a nota</strong>.</>,
          <>A nota entra como pendente, com o selo <strong>Digitada</strong>, e ainda não criou compra, estoque nem conta a pagar. Depois é <strong>Lançar</strong>, como qualquer nota.</>,
        ]}
        problemas={[
          {
            quando: "“Esta nota já foi recebida em …” ou “Esta nota já foi digitada à mão em …” embaixo do campo da chave",
            fazer: "Não digite de novo: clique em Abrir a nota. Se a frase diz que a nota já foi recebida, ela já foi importada: siga por ela. Se diz que já foi digitada à mão, o XML não a troca: confira os valores com o DANFE antes de lançar.",
          },
          {
            quando: "“Nota de serviço não se lança aqui. Use Bipar nota, em Notas recebidas.”",
            fazer: <>A chave de 50 números é de nota de serviço. Em Notas recebidas, clique em <strong>Bipar</strong> e siga <Link className="underline" href={`${B}/notas-recebidas#nfse-sem-xml`}>Nota de serviço sem XML</Link>. Se você tem o XML, siga <Link className="underline" href={`${B}/notas-recebidas#importar-nfse`}>Importar a nota de serviço</Link>.</>,
          },
          {
            quando: "O total não bate",
            fazer: "Confira item por item contra o papel, e o frete, o desconto e as outras despesas. Quem digita pode ter trocado um número.",
          },
          {
            quando: "A empresa que recebeu não aparece na lista",
            fazer: "Só aparecem as empresas com CNPJ cadastrado, porque a nota é da empresa pelo CNPJ. Peça ao dono ou ao gerente geral para cadastrar o CNPJ dela em Configurações > Empresas e abra o painel de novo.",
          },
        ]}
      >
        <Chamada tipo="dica">
          <p>A nota digitada vale o que o papel vale: o Tibé não a conferiu com a Receita. Por isso a ficha mostra o aviso para conferir os valores com o DANFE antes de lançar.</p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="transportadora-e-anotacao">Transportadora e anotação</Subtitulo>
      <Tarefa
        paraQueServe="Guardar na nota quem transportou a mercadoria e uma anotação sua, para achar depois. Nada disso é obrigatório."
        passos={[
          <>Na nota impressa, o bloco <strong>Transporte e anotação</strong> tem <strong>Transportadora</strong>, <strong>CNPJ ou CPF da transportadora</strong>, <strong>Frete por conta de</strong> e <strong>Anotação</strong>. Preencha só o que quiser.</>,
          <>Na nota importada por XML, a transportadora e o frete vêm do arquivo, e a ficha mostra <strong>Transportadora</strong> e <strong>Frete</strong> quando existem. O texto de informações complementares impresso na nota aparece no bloco <strong>Informações da nota</strong>, só para leitura.</>,
          <>A <strong>Anotação</strong> é sua, não vem do XML e não sai impressa. Para escrever ou mudar, abra a nota e, no bloco <strong>Anotação</strong>, clique em <strong>Editar anotação</strong>, escreva (até 2000 caracteres) e clique em <strong>Guardar a anotação</strong>. Em branco, apaga. Vale em qualquer situação da nota, inclusive depois de lançada ou descartada, para quem cuida das notas.</>,
        ]}
        problemas={[
          {
            quando: "Não vejo o botão Editar anotação",
            fazer: "Só quem cuida das notas (o Dono, o Gerente geral e o Financeiro) abre as notas recebidas e edita a anotação.",
          },
          {
            quando: "A nota importada não mostra transportadora",
            fazer: "O XML não trazia. A transportadora só aparece quando o arquivo a informa.",
          },
        ]}
      />

      <Subtitulo id="recusa-de-cnpj">Quando a recusa é de CNPJ</Subtitulo>
      <Tarefa
        paraQueServe="Entender por que o Tibé recusa uma nota por CNPJ e o que fazer quando o CNPJ certo está na conta."
        passos={[
          "A recusa diz o CNPJ da nota e lista as empresas da conta, cada uma com o seu CNPJ (ou “sem CNPJ”, quando falta cadastrar).",
          "Compare o CNPJ da nota com a lista. Se a nota é mesmo de outra empresa, ela não pertence a esta conta.",
          <>Se a nota é de uma empresa sua e o CNPJ dela está errado ou vazio, corrija em <strong>Configurações</strong> &gt; <strong>Empresas</strong> e importe ou digite a nota de novo. O painel também tem os links <strong>Abrir as empresas</strong> e <strong>Abrir as lojas</strong>.</>,
          "Se a conta ainda não tem empresa cadastrada, a recusa diz isso: cadastre a empresa em Configurações, Empresas.",
        ]}
        problemas={[
          {
            quando: "“...está arquivada”",
            fazer: "A empresa dona do CNPJ foi arquivada e não recebe notas. Peça ao Dono para desarquivá-la, ou confirme que a nota não é dela.",
          },
        ]}
      />

      <Subtitulo id="lancar-a-nota">Lançar a nota</Subtitulo>
      <Tarefa
        paraQueServe="Transformar a nota pendente em compra de mercadoria, em despesa, ou nas duas, com a conta a pagar nascendo junto."
        passos={[
          <>Na lista de <strong>Notas recebidas</strong>, clique no número da nota e, em cima, em <strong>Lançar</strong>.</>,
          <>Escolha a <strong>Loja</strong> que recebeu a nota (quem tem uma loja só não vê o campo) e confira a <strong>Data da compra</strong>. Ela começa na data de emissão da nota.</>,
          <>Em cada item da NF-e, escolha o destino (no CT-e e na NFS-e ele já vem fixo): <strong>Uso e consumo</strong> (o que a loja gasta: vira conta a pagar, e só entra no estoque se você escolher o <strong>Material</strong>), <strong>Matéria-prima</strong> (entra no estoque com o custo da nota), <strong>Mercadoria para revenda</strong> (entra no estoque com o custo da nota), <strong>Bonificação</strong> (entra no estoque com custo zero) ou <strong>Outra despesa</strong> (vai só para a conta a pagar). Uma nota pode misturar os destinos.</>,
          <>No <strong>Uso e consumo</strong>, no campo <strong>Produto</strong>, marque se o item é <strong>PRODUTO USO E CONSUMO (TRIBUTADO)</strong> ou <strong>PRODUTO USO E CONSUMO ST</strong>. O CFOP de entrada sugerido aparece embaixo, só para consulta.</>,
          <>Ainda no <strong>Uso e consumo</strong>, o campo <strong>Material</strong> é opcional: com o material, a quantidade entra no estoque ao lançar. Escolha o material e, se tiver, a embalagem, ou clique em <strong>Criar material</strong>. Em <strong>Sem material</strong>, a linha é lançada como sempre. Veja <Link className="underline" href={`${B}/tipo-de-produto#material-pela-nota`}>Entrada do material pela nota</Link>.</>,
          <>Se vários itens têm o mesmo destino, escolha em um deles e clique em <strong>Aplicar a todos os itens</strong>. O produto de cada item não muda, a não ser quando o destino passa de Uso e consumo para outro, ou de outro para Uso e consumo: aí o material ou o produto é limpo e precisa ser escolhido de novo. O brinde que a nota não soma no total não é pago: com matéria-prima ou revenda, ele vai para <strong>Bonificação</strong>. Em nota com mais de 4 itens, o item já resolvido vem recolhido: clique nele para abrir.</>,
          "Nos itens de matéria-prima, de revenda e de bonificação, escolha o produto (dá para pesquisar pelo nome) e, se tiver, a embalagem. O Tibé já sugere o que sabe, e a linha diz de onde veio a sugestão: “Ligado como na última nota deste fornecedor” (o item vem ligado como da última vez), “Achado pelo código de barras” (o código da nota é o de um produto seu) ou “Destino sugerido pelo CFOP da nota” (só o destino, que você confere).",
          "Confira cada sugestão antes de seguir: o Tibé sugere, quem lança decide.",
          <>Se o produto ainda não existe, clique em <strong>Criar produto</strong>, dentro do item. Preencha o nome, a categoria e a unidade-base e clique em <strong>Criar e ligar ao item</strong>: quem lança a nota cria o produto pela nota, sem pedir ao Gestor. Criado num item de matéria-prima, o produto nasce como matéria-prima e não aparece no Vender. Se a unidade-base for saca ou fardo, preencha também o <strong>Conteúdo</strong>, que é obrigatório. O código de barras da nota só passa para o campo <strong>Código de barras</strong> da embalagem se a unidade-base não for saca nem fardo (nesses dois a opção de criar a embalagem nem aparece), você marcar <strong>Criar também a embalagem em que o fornecedor vende</strong> e o código tiver 8 ou 13 números.</>,
          <>Se algum item é despesa, escolha o <strong>Centro de custo da despesa</strong>. É um só para todos os itens de despesa da nota. No CT-e e na NFS-e, é nele que entra o frete ou o serviço.</>,
          <>Se a nota tem item de matéria-prima, de revenda ou de bonificação, aparece a caixa <strong>A mercadoria já chegou?</strong>, que já vem marcada. Desmarque se a mercadoria ainda não chegou: o estoque só entra quando alguém receber a compra. Em nota com mercadoria e material juntos, desmarcar <strong>A mercadoria já chegou?</strong> segura só a mercadoria: o material entra no estoque ao lançar a nota.</>,
          <>Confira o quadro com <strong>Compra</strong>, <strong>Despesa</strong>, <strong>Bonificação</strong> e <strong>A pagar</strong>, e o resumo em cima do botão, que diz quantos itens vão para cada destino e quanto somam. Em <strong>Pagamento</strong>, escolha <strong>À vista</strong> (diga de onde saiu o dinheiro: a gaveta da loja ou uma conta) ou <strong>Parcelas</strong>. As parcelas vêm das duplicatas da nota, e a soma precisa fechar o total a pagar.</>,
          <>Clique em <strong>Lançar nota</strong>. A compra e as contas nascem juntas, ou nada nasce.</>,
        ]}
        problemas={[
          {
            quando: "“Escolha o destino do item ...” ou “Ligue o item ... a um produto”",
            fazer: "Falta o destino ou o produto de algum item. O painel mostra o número do item: ajuste e clique em Lançar nota de novo.",
          },
          {
            quando: "“As parcelas somam ... e a nota tem ... a pagar”",
            fazer: "A soma das parcelas não fecha. Ajuste os valores até a linha embaixo dizer “As parcelas fecham o total a pagar”.",
          },
          {
            quando: "“Diga de onde saiu o dinheiro: a gaveta da loja ou uma conta”",
            fazer: "A nota é à vista e falta dizer de onde o dinheiro saiu. Com a gaveta, precisa haver um caixa com turno aberto na loja.",
          },
          {
            quando: "“Esta nota é de uma propriedade do Dono”",
            fazer: "Compra de propriedade do dono não passa por nota. Lance pela tela de Compras.",
          },
          {
            quando: "O painel avisa que o saldo da conta vai ficar negativo",
            fazer: "Nada foi gravado. Se for isso mesmo, clique em Confirmar mesmo assim. Se não, troque a conta ou o valor.",
          },
          {
            quando: "“O fornecedor ... está arquivado: desarquive em Fornecedores para lançar esta nota”",
            fazer: "A tela avisa isso em cima da nota, com um link para a ficha do fornecedor. Desarquive o fornecedor em Fornecedores e lance a nota de novo.",
          },
          {
            quando: "“Nenhuma loja da empresa ... está ao seu alcance”",
            fazer: "Você não enxerga nenhuma loja da empresa dona da nota, e por isso o botão Lançar nem aparece na nota: no lugar dele, a tela mostra essa frase. Peça ao Dono para lançar, ou para ligar você à loja.",
          },
        ]}
      >
        <Figura id="nota-lancar" />
        <p className="text-texto">
          Nota de uma máquina usada: cadastre a ficha antes, como <strong>Aguardando a nota</strong>, e escolha a máquina no
          item. Veja <Link className="underline" href={`${B}/maquinas-usadas#cadastrar`}>Gestão de Máquinas</Link>.
        </p>
      </Tarefa>

      <Subtitulo id="corrigir-lancamento">Corrigir um lançamento errado</Subtitulo>
      <Tarefa
        paraQueServe="Consertar uma nota lançada com o destino, o centro de custo, a loja ou as parcelas erradas, sem desfazer cada coisa à mão."
        passos={[
          <>Abra a nota lançada e clique em <strong>Corrigir lançamento</strong>.</>,
          <>Escreva o <strong>Motivo</strong> e clique em <strong>Desfazer e corrigir</strong>. O Tibé cancela, de uma vez, as contas, a compra e o estoque que a nota gerou. O Histórico guarda o motivo e quem corrigiu.</>,
          <>Se a nota foi paga no próprio lançamento, à vista, o painel mostra antes o <strong>Dinheiro que volta</strong>: quanto, para qual conta ou gaveta e em que data. Para a conta bancária, volta na data em que saiu (ou hoje, se aquele mês já foi fechado). Para a gaveta, volta hoje, e precisa haver um caixa aberto na loja.</>,
          <>A nota volta para pendente, com o destino e o produto de cada item já preenchidos. Mude o que estava errado e clique em <strong>Lançar</strong> de novo.</>,
        ]}
        problemas={[
          {
            quando: "“A conta ... já tem pagamento. Estorne o pagamento antes de corrigir o lançamento.”",
            fazer: "Abra a conta em A pagar, na aba Pagas, clique em Estornar e volte à nota.",
          },
          {
            quando: "“O pagamento de ... já foi conferido com o banco. Desfaça a conferência antes.”",
            fazer: "No extrato da conta, clique em Desfazer a conferência na linha daquela saída. Se o par foi feito na conciliação, use Desfazer na aba Casadas. Depois volte à nota.",
          },
          {
            quando: "“Este lançamento já foi pago: ... Confira e confirme de novo.”",
            fazer: "O valor que volta mudou enquanto o painel estava aberto, porque alguém estornou uma parte. O painel já mostra o valor novo, e o motivo continua escrito: confira e confirme.",
          },
          {
            quando: "“A conta ... é de um mês fechado.”",
            fazer: "O mês do lançamento já foi fechado. Fale com quem fechou o mês antes de corrigir.",
          },
          {
            quando: "Não vejo o botão Corrigir lançamento",
            fazer: "Ele só aparece na nota lançada, para quem pode cancelar a compra e as contas dela. Se tudo já foi cancelado à mão, o botão que aparece é Voltar para pendente.",
          },
        ]}
      />

      <Subtitulo id="importar-cte">Importar o CT-e (o frete da transportadora)</Subtitulo>
      <Tarefa
        paraQueServe="Trazer o conhecimento de frete (CT-e) que a transportadora mandou e lançar o frete como conta a pagar."
        passos={[
          <>Em <strong>Notas recebidas</strong>, clique em <strong>Importar XML</strong> e escolha o arquivo .xml do CT-e. É o mesmo botão da NF-e: o Tibé reconhece o documento sozinho.</>,
          "O CT-e entra como pendente. O fornecedor é a transportadora, e a empresa é a de quem paga o frete (o tomador). Ele tem um item só, com o valor do frete.",
          <>Confira o trajeto e as notas transportadas no bloco <strong>Informações da nota</strong>. Clique em <strong>Lançar</strong> e escolha o centro de custo. O destino não se escolhe: é sempre <strong>Prestação de serviço de transporte</strong>. O CT-e não traz vencimento: informe a data em <strong>Parcelas</strong>. No próximo CT-e da mesma transportadora, o Tibé já sugere o centro.</>,
        ]}
        problemas={[
          {
            quando: "“Quem paga este frete é ..., que não é de nenhuma empresa desta conta”",
            fazer: "O frete é por conta de outra empresa, e a conta não é sua. Se o CNPJ é seu, cadastre-o na empresa ou na loja e importe de novo.",
          },
          {
            quando: "A ficha avisa que uma venda já lançou frete desta transportadora",
            fazer: "Compare o valor e a data. Se for o mesmo frete, descarte o CT-e, para não pagar duas vezes. O aviso só aparece quando a transportadora foi informada na venda.",
          },
        ]}
      />

      <Subtitulo id="importar-nfse">Importar a nota de serviço (NFS-e)</Subtitulo>
      <Tarefa
        paraQueServe="Trazer a nota de um prestador de serviço (conserto, manutenção, sistema) e lançar o serviço como conta a pagar. Quem importa e lança é o Dono, o Gerente geral ou o Financeiro."
        passos={[
          <>Peça ao prestador o <strong>arquivo XML</strong> da nota. O PDF e o QR Code não se importam. Sem o XML, siga <Link className="underline" href={`${B}/notas-recebidas#nfse-sem-xml`}>Nota de serviço sem XML</Link>.</>,
          <>Em <strong>Notas recebidas</strong>, clique em <strong>Importar XML</strong> e escolha o arquivo. É o mesmo botão da NF-e: o Tibé reconhece o documento sozinho.</>,
          <>A nota entra como pendente, com a marca <strong>NFS-e</strong>. O fornecedor é o prestador, e a empresa é a de quem contratou o serviço (o tomador). Ela tem um item só, o serviço, e a descrição inteira fica no bloco <strong>Informações da nota</strong>.</>,
          <>Clique em <strong>Lançar</strong> e escolha o <strong>Centro de custo da despesa</strong>. O destino não se escolhe: é sempre <strong>Prestação de serviço</strong>.</>,
          <>A nota de serviço não traz vencimento. Em <strong>Pagamento</strong>, escolha <strong>À vista</strong> ou informe a data em <strong>Parcelas</strong>.</>,
          "O valor a pagar é o líquido da nota. Quando há imposto retido, o Tibé lança só o líquido ao prestador: a guia do imposto você lança à parte, em A pagar.",
        ]}
        problemas={[
          {
            quando: "“Este arquivo não é o XML original da nota de serviço: falta a assinatura do sistema nacional”",
            fazer: <>O arquivo foi remontado por um site de consulta. Peça ao prestador o XML da nota. Aqui não há como aceitar sem a assinatura. Se o XML não vier, veja <Link className="underline" href={`${B}/notas-recebidas#nfse-sem-xml`}>Nota de serviço sem XML</Link>.</>,
          },
          {
            quando: "“Esta nota foi gerada pelo sistema da prefeitura.”",
            fazer: "O Tibé ainda lê só a nota do sistema nacional. Lance o valor como conta avulsa, em A pagar.",
          },
          {
            quando: "“Quem tomou este serviço é ..., que não é de nenhuma empresa desta conta”",
            fazer: "A nota foi feita para outro CNPJ ou CPF. Se o CNPJ é seu, cadastre-o na empresa ou na loja e importe de novo. Se não é, peça ao prestador para corrigir a nota.",
          },
          {
            quando: "“Esta nota de serviço é de teste (homologação) e não vale.”",
            fazer: "Peça ao prestador a nota de verdade.",
          },
        ]}
      />

      <Subtitulo id="nfse-sem-xml">Nota de serviço sem XML (bipar ou digitar a chave)</Subtitulo>
      <Tarefa
        paraQueServe="Guardar a nota de serviço quando você tem só a nota impressa ou o QR Code dela. Quem guarda é o Dono, o Gerente geral ou o Financeiro."
        passos={[
          <>Em <strong>Notas recebidas</strong>, clique em <strong>Bipar</strong>.</>,
          <>No campo <strong>Chave de acesso</strong>, bipe o QR Code da nota ou digite a chave (50 números) e clique em <strong>Abrir a nota</strong>. Se a nota já está no Tibé, a ficha dela abre.</>,
          <>Se a nota é nova, abre o painel <strong>Digitar a nota de serviço</strong>. No alto ele mostra o que a chave diz: <strong>Prestador:</strong> (CNPJ ou CPF), <strong>Nota:</strong> (o número) e <strong>UF e mês:</strong>.</>,
          <>A <strong>Chave de acesso</strong> já vem preenchida. Escolha a <strong>Empresa que recebeu</strong>.</>,
          <>Se o prestador ainda não está em Fornecedores, digite o <strong>Nome do prestador</strong>. Se já está, o painel mostra <strong>Prestador já cadastrado:</strong> e o nome.</>,
          <>Preencha a <strong>Data de emissão</strong>, a <strong>Descrição do serviço</strong> e o <strong>Valor do serviço (R$)</strong>.</>,
          <>Se quiser, preencha <strong>Descontos e retenções (R$)</strong> (o valor a pagar é o do serviço menos este), o <strong>Vencimento</strong> e a <strong>Anotação</strong>.</>,
          <>Clique em <strong>Guardar a nota</strong>. Ela entra como pendente, com o selo <strong>Digitada</strong>, e ainda não cria conta a pagar. Depois é <strong>Lançar</strong>, como na nota de serviço por XML.</>,
          "O Tibé não confere esta nota com a prefeitura. Antes de lançar, confira os valores com a nota de serviço.",
        ]}
        problemas={[
          {
            quando: "Fechei o painel sem guardar",
            fazer: <>No painel do <strong>Bipar</strong>, clique em <strong>Digitar esta nota</strong> para abrir de novo, ou em <strong>Importar XML</strong> se o arquivo chegou.</>,
          },
          {
            quando: "“Esta nota já foi recebida em …” ou “Esta nota já foi digitada à mão em …”",
            fazer: <>A nota já está no Tibé: clique em <strong>Abrir a nota</strong>. Se ela entrou pelo XML, siga por ela. Se foi digitada à mão, o XML não a troca: confira os valores com a nota de serviço antes de lançar.</>,
          },
          {
            quando: "“A data de emissão não pode ser futura.”",
            fazer: "Confira a data impressa na nota.",
          },
          {
            quando: "“O valor líquido precisa ser maior que zero.”",
            fazer: "Os descontos e retenções não podem ser iguais ou maiores que o valor do serviço. Confira os dois valores.",
          },
          {
            quando: "A empresa que recebeu não aparece na lista",
            fazer: "Só aparecem as empresas com CNPJ cadastrado. Peça ao Dono ou ao Gerente geral para cadastrar o CNPJ em Configurações > Empresas.",
          },
        ]}
      >
        <Figura id="nfse-digitada" />
      </Tarefa>

      <Subtitulo id="descartar-a-nota">Descartar e voltar para pendente</Subtitulo>
      <Tarefa
        paraQueServe="Tirar do caminho uma nota que não gera nada aqui, e desfazer um lançamento ou um descarte feito por engano."
        passos={[
          <>Abra a nota pendente e clique em <strong>Descartar</strong>.</>,
          <>Escreva o <strong>Motivo</strong> (por exemplo, “nota de uma compra que não fizemos”) e clique em <strong>Descartar nota</strong>. Nada é apagado: a nota fica guardada como descartada, com o motivo e o nome de quem descartou.</>,
          <>Para desfazer, abra a nota descartada e clique em <strong>Voltar para pendente</strong>.</>,
          "Uma nota já lançada só volta se a compra dela estiver cancelada e as contas que ela gerou estiverem arquivadas. Enquanto isso não acontece, o botão não aparece e a nota explica o que falta.",
        ]}
        problemas={[
          {
            quando: "“Diga por que a nota não gera nada aqui”",
            fazer: "O motivo é obrigatório, de 3 a 500 caracteres.",
          },
          {
            quando: "“Para voltar esta nota, cancele antes a compra e arquive as contas que ela gerou”",
            fazer: "A frase aparece para quem não pode cancelar a compra ou as contas. Peça ao Dono ou ao Gerente geral, que têm o botão Corrigir lançamento.",
          },
        ]}
      />

      <Subtitulo id="bipar-no-escritorio">Bipar no escritório</Subtitulo>
      <Tarefa
        paraQueServe="Achar a nota pelo código de barras do DANFE (a nota impressa) ou pelo QR Code da nota de serviço, sem procurar na lista."
        passos={[
          <>Em <strong>Notas recebidas</strong>, clique em <strong>Bipar</strong>. O cursor já fica no campo <strong>Chave de acesso</strong>.</>,
          "Bipe o código de barras do DANFE com o leitor. Ele digita a chave de acesso (44 caracteres) e dá Enter sozinho, do mesmo jeito que no Vender. A câmera do celular ainda não bipa: no celular, digite a chave.",
          <>Sem leitor, digite a chave. Pode ser com espaços, em grupos de quatro, como vem impressa na nota. Clique em <strong>Abrir a nota</strong>.</>,
          <>A nota de serviço também se acha aqui, pela chave de 50 números. Se ela ainda não está no Tibé, abre o formulário para digitar: veja <Link className="underline" href={`${B}/notas-recebidas#nfse-sem-xml`}>Nota de serviço sem XML</Link>.</>,
          "A nota abre na própria tela. O bipar só procura: ele não grava nada.",
        ]}
        problemas={[
          {
            quando: "“Este código não é uma chave de NF-e.”",
            fazer: "A chave da NF-e tem 44 caracteres, a da nota de serviço tem 50, e o último número confere com os outros. Pode ter faltado ou sobrado um número, ou o leitor pegou outro código da folha. Bipe de novo o código grande do DANFE ou o QR Code da nota de serviço.",
          },
          {
            quando: "“Nenhuma nota com esta chave foi importada. Use Importar XML.”",
            fazer: <>A chave está certa, mas ninguém trouxe essa nota. O código de barras traz só o número dela, e não os itens. No próprio painel, clique em <strong>Importar XML</strong> ou em <strong>Digitar esta nota</strong>, que já abre com a chave preenchida. O CT-e só entra pelo XML.</>,
          },
          {
            quando: "“Bipe ou digite a chave de acesso.”",
            fazer: "Você clicou em Abrir a nota com o campo vazio. Bipe ou digite a chave.",
          },
        ]}
      />

      <Subtitulo id="bipar-na-loja">Bipar na loja e receber</Subtitulo>
      <Tarefa
        paraQueServe="Quando a mercadoria chega com a nota impressa, achar a compra dela e dar entrada no estoque, sem abrir a lista. É para quem recebe na loja: o Vendedor, o Gestor, o Gerente geral e o Dono. O Caixa e o Financeiro não recebem por aqui."
        passos={[
          <>Em <strong>Compras</strong>, clique em <strong>Bipar nota</strong>.</>,
          "Bipe o código de barras do DANFE (ou digite a chave) e dê Enter, ou clique em Procurar. O leitor funciona como no Vender.",
          "O painel mostra o fornecedor, o número e a série da nota e a loja. Confira se é a nota que está na sua mão.",
          <>Se a compra está <strong>pendente</strong>, clique em <strong>Receber agora</strong>. O estoque entra na hora e o Histórico guarda quem recebeu.</>,
          "Se a compra já foi recebida, o painel diz o dia. Se foi cancelada, diz que foi cancelada. Nos dois casos não há botão.",
        ]}
        problemas={[
          {
            quando: "“Esta nota ainda não foi lançada pelo escritório.”",
            fazer: "O XML foi importado, mas ninguém lançou a nota, então ainda não existe compra para receber. Avise o escritório. O painel não mostra valor nem itens de propósito.",
          },
          {
            quando: "“Nenhuma nota com esta chave chegou ao escritório.”",
            fazer: <>O escritório ainda não trouxe essa nota. Quem cuida das notas vê, no painel, o botão <strong>Lançar esta nota à mão</strong>, que leva à digitação da nota impressa (veja <Link className="underline" href={`${B}/notas-recebidas#lancar-nota-impressa`}>Lançar a nota impressa</Link>). Quem não cuida das notas lê a quem pedir, e o escritório importa o XML ou digita a nota.</>,
          },
          {
            quando: "“Esta é a chave de uma nota de serviço (NFS-e).”",
            fazer: "Nota de serviço não tem mercadoria para receber. Se você está com o papel na mão, entregue ao escritório.",
          },
          {
            quando: "“Esta nota foi lançada sem compra de mercadoria: não há o que receber.”",
            fazer: "O escritório lançou a nota só como despesa. Não há mercadoria a receber por ela.",
          },
          {
            quando: "“Esta nota foi descartada pelo escritório: ela não gera compra.”",
            fazer: "O escritório decidiu que a nota não vale. Se a mercadoria chegou mesmo assim, fale com ele.",
          },
          {
            quando: "“A compra desta nota é de outra loja.”",
            fazer: "A compra foi lançada para uma loja que você não vê. Confira se a mercadoria é da sua loja e fale com o escritório.",
          },
          {
            quando: "O leitor bipou a mesma nota de novo, depois de receber",
            fazer: "O Tibé não recebe duas vezes. Depois de receber, o painel fecha e limpa. Se você bipar a mesma nota outra vez, ele mostra “Recebida em” e o dia, sem botão, e o estoque entra uma vez só.",
          },
          {
            quando: "“Essa compra já foi recebida.”",
            fazer: "Duas pessoas clicaram em Receber agora ao mesmo tempo, e a outra chegou primeiro. A frase fica no rodapé e o painel refaz a busca sozinho: o bloco passa a mostrar “Recebida em” e o dia, sem botão. O estoque entrou uma vez só.",
          },
        ]}
      >
        <Figura id="compra-bipar" />
        <Chamada tipo="dica">
          <p>O leitor de código de barras não precisa de configuração: ele age como um teclado que digita a chave e aperta Enter. O mesmo que você já usa para bipar produto no Vender.</p>
        </Chamada>
      </Tarefa>
    </div>
  );
}

export function ParteDeEstoque() {
  return (
    <div className="space-y-2">
      <Tarefa
        paraQueServe="Saber o que tem na loja, corrigir quando a prateleira não bate e ser avisado do que precisa repor."
        passos={[
          <>Abra <strong>Meu Empório</strong>, o grupo <strong>Estoque</strong> e a tela <strong>Estoque</strong>. A loja é a do topo: com mais de uma loja, escolha uma ou deixe em <strong>Todas</strong> (quem tem uma loja só não vê o seletor).</>,
          <>Abra a aba <strong>Tudo</strong>. Veja cada produto com o saldo lacrado (embalagens fechadas) e o avulso (solto). Embalagens fechadas do mesmo tamanho aparecem numa linha só, por exemplo “10 sacas de 40 kg (Saca 40 kg / ATACADO)”. A lista vem em páginas: embaixo, os números levam às outras, e dá para escolher 20, 40, 80 ou 100 por página.</>,
          <>O material da loja (papel, produto de limpeza) não está na aba <strong>Tudo</strong>: ele fica na aba <strong>Uso e consumo</strong>, só em quantidade. Veja <Link className="underline" href={`${B}/tipo-de-produto`}>Tipo de produto e material de uso e consumo</Link>.</>,
          <>Para corrigir um saldo, abra o produto e, no cartão da loja, clique em <strong>Contar estoque</strong>. Digite o que você contou nas duas colunas. Para o lacrado, há um campo por tamanho de embalagem, e não um por nome.</>,
          <>Para registrar o que estragou, venceu ou sumiu, clique em <strong>Registrar perda</strong> no mesmo cartão e escolha o motivo. O material de uso e consumo não tem perda: use <strong>Registrar uso</strong>.</>,
          <>Defina o mínimo e o máximo de cada produto naquela loja, no botão <strong>Limites</strong> do mesmo cartão.</>,
        ]}
        problemas={[
          {
            quando: "A perda é recusada por falta de saldo",
            fazer: "Você não pode perder mais do que existe. Faça uma contagem antes, ou peça ao Dono para liberar o estoque negativo.",
          },
          {
            quando: "A venda foi recusada por falta de saldo",
            fazer: "Confira a contagem. Se a mercadoria existe mas a compra ainda não foi lançada, lance a compra ou peça ao Dono para liberar o negativo.",
          },
          {
            quando: "“A mesma embalagem aparece duas vezes”",
            fazer: "Você mandou duas apresentações do mesmo tamanho na mesma operação (contagem, perda ou outra). Elas são a mesma saca: digite a quantidade uma vez só, no campo do tamanho.",
          },
          {
            quando: "A loja não aparece na tela do produto",
            fazer: "O produto não é dessa loja. Quem enxerga todas as lojas abre o produto, clica em Editar ao lado de Lojas deste produto e inclui a loja. Loja que ainda tem estoque continua aparecendo, com a marca Fora das lojas do produto.",
          },
        ]}
      >
        <Figura id="estoque-por-loja" />
        <Animacao id="estoque-atacado-mesma-saca" />
        <p className="text-texto">
          As máquinas usadas não entram nesta tela: veja <Link className="underline" href={`${B}/maquinas-usadas`}>Gestão de Máquinas</Link>.
        </p>
      </Tarefa>

      <Subtitulo>Mínimo, máximo e Precisa repor</Subtitulo>
      <Tarefa
        paraQueServe="Ser avisado do que está acabando e saber quanto comprar."
        passos={[
          "Defina o mínimo (o menor saldo aceitável) e o máximo (até onde vale encher a prateleira) de cada produto.",
          <>Abra a aba <strong>Precisa repor</strong>, a que a tela mostra primeiro. Os produtos abaixo do mínimo aparecem com a quantidade sugerida.</>,
          "A quantidade sugerida é o máximo menos o saldo e menos o que já foi comprado e ainda não chegou.",
          <>O Dono vê o botão <strong>Encaminhar à Lista</strong>: ele manda o item para a Lista de Compra. A Lista é da fazenda, e a equipe do Empório, o Gerente geral inclusive, não a vê.</>,
        ]}
      >
        <Figura id="estoque-precisa-repor" />
      </Tarefa>
    </div>
  );
}

export function ParteDeTransferencias() {
  return (
    <div className="space-y-2">
      <Tarefa
        paraQueServe="Mandar mercadoria de uma loja para outra e conferir quando ela chega."
        passos={[
          <>Quem envia é o Gestor da loja de origem, o Dono ou o Gerente geral. Abra <strong>Transferências</strong> e clique em nova transferência.</>,
          "Escolha a loja de destino. Você sempre envia da sua loja para outra, nunca o contrário.",
          "Adicione os itens, com a quantidade lacrada e a avulsa separadas.",
          "Envie. A mercadoria sai do seu estoque e fica em trânsito.",
          "Quem está na loja de destino abre a transferência e digita, em cada item, o que chegou.",
          "Se chegou tudo, confirme: o estoque do destino aumenta na hora.",
        ]}
        problemas={[
          {
            quando: "Você enviou errado",
            fazer: "Enquanto ela está em trânsito, quem enviou, o Gestor da origem, o Dono ou o Gerente geral podem cancelar. Tudo volta para a sua loja.",
          },
          {
            quando: "Você tentou receber mais do que foi enviado",
            fazer: "O sistema recusa. Confira o envio com a loja de origem.",
          },
          {
            quando: "A transferência está parada há mais de dois dias",
            fazer: "Ela aparece no Meu Dia de quem cuida das duas lojas. Ligue para a outra loja e confirme.",
          },
        ]}
      >
        <Figura id="transferencia-nova" />
        <Figura id="transferencia-receber" />
      </Tarefa>

      <Subtitulo>Quando chega com diferença</Subtitulo>
      <Tarefa
        paraQueServe="Resolver a transferência que chegou a menos, sem esconder o erro."
        passos={[
          "No recebimento, digite o que chegou de verdade, mesmo que seja menos.",
          <>A transferência vira <strong>Aguardando o Gestor</strong>. Nada entra no estoque do destino ainda.</>,
          "O Gestor do destino, o Dono ou o Gerente geral abrem a transferência e escolhem como resolver, sempre com um motivo.",
          <><strong>Perda no caminho</strong>: a diferença vira perda da loja que enviou.</>,
          <><strong>Não foi enviada</strong>: a diferença volta para o estoque da loja que enviou.</>,
        ]}
        problemas={[
          {
            quando: "Chegou mais do que o enviado",
            fazer: "O sistema recusa. Sobra escondida esconde erro de envio. Confira a quantidade com a loja de origem.",
          },
        ]}
      >
        <Figura id="transferencia-aguardando-gestor" />
        <Chamada tipo="saiba">
          <p>A transferência aguardando o Gestor aparece no Meu Dia dele, para ninguém esquecer.</p>
        </Chamada>
      </Tarefa>
    </div>
  );
}
