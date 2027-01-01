import Link from "next/link";
import { Chamada } from "../_components/chamada";
import { Figura } from "../_components/figura";
import { TabelaDePermissoes } from "../_components/tabela-de-permissoes";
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

function Passos({ itens }: { itens: React.ReactNode[] }) {
  return (
    <ol className="list-decimal space-y-1 pl-5 text-texto marker:font-semibold">
      {itens.map((i, n) => (
        <li key={n}>{i}</li>
      ))}
    </ol>
  );
}

function Titulo({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xl font-semibold text-texto">{children}</h2>;
}

export function ParteDono() {
  return (
    <div className="space-y-4">
      <p>
        Você é o Dono. Tudo o que o sistema faz, você pode fazer, em todas as lojas. O Gerente geral tem o mesmo poder
        no Empório, só não cria nem altera o Dono, e vê só o Empório: a fazenda e o Financeiro são do Dono. Este texto
        vale para os dois.
      </p>

      <Titulo>O que você faz no dia a dia</Titulo>
      <Lista
        itens={[
          <>Olhar o <Link className="underline" href={`${B}/estatisticas#resultado`}>resultado das lojas</Link> (Estatísticas, aba <strong>Resultado</strong>) e ver se a conta fecha.</>,
          <>Abrir <Link className="underline" href={`${B}/estatisticas#vendas`}>Estatísticas, aba Vendas</Link>, para ver as vendas por vendedor, por produto e por loja, e os produtos parados. O relatório mostra quanto cada um vendeu e a comissão dele, pelo percentual do cadastro de Vendedores.</>,
          <>Acompanhar os <Link className="underline" href={`${B}/orcamento`}>Orçamentos</Link> que ainda não viraram venda e ligar para quem não voltou.</>,
          <>Montar e ajustar a <Link className="underline" href={`${B}/equipe`}>Equipe</Link>: quem é Gerente geral, Gestor, Vendedor ou Caixa.</>,
          <>Decidir o preço da loja, o limite de desconto e as despesas fixas, ou deixar isso com o Gestor de cada loja. O vendedor vende pelo preço da tabela da loja e pode subir o preço de um item (acréscimo), sem PIN; para vender por menos, ele usa o desconto, que tem limite. Você também tem o seu PIN de autorização (Configurações &gt; Minha senha) e apaga o PIN de alguém na Equipe, em <strong>Apagar PIN</strong>.</>,
          <>Cuidar dos <Link className="underline" href={`${B}/franqueados`}>Franqueados</Link>: cadastrar, ver o saldo e pagar o crédito que cada um acumulou.</>,
          <>Cuidar dos <Link className="underline" href={`${B}/vendedores`}>Vendedores</Link>: cadastrar quem vende, definir o percentual de comissão, ver o extrato e pagar a comissão que cada um acumulou.</>,
          <>Conferir o <Link className="underline" href={`${B}/historico`}>Histórico</Link> quando precisar saber quem fez o quê.</>,
        ]}
      />

      <Titulo>O que só você faz</Titulo>
      <Lista
        itens={[
          "Criar e arquivar loja, e cadastrar as contas bancárias, com o CNPJ, o favorecido e as lojas onde cada uma recebe PIX.",
          "Definir a composição e os percentuais do produto.",
          "Ver o Resultado de Todas as lojas, com o detalhe do mês, em Estatísticas (a loja do topo em Todas). Quem alcança só algumas lojas vê a soma e a lista Loja por loja, sem esse detalhe.",
          "Cadastrar a Equipe e ligar as permissões extras do Vendedor.",
          "Liberar o estoque negativo de uma loja, quando for preciso vender antes de lançar a compra.",
          <>Mudar, em <Link className="underline" href={`${B}/configuracoes`}>Configurações</Link>, o que vale para a conta toda: a validade do orçamento, a largura da bobina, o rodapé do orçamento, o rodapé da venda e o logo.</>,
        ]}
      />

      <Chamada tipo="saiba">
        <p>
          Em <Link className="underline" href={`${B}/configuracoes`}>Configurações</Link>, o Gestor também mexe no que é da loja dele: o cabeçalho (CNPJ, endereço,
          telefone e WhatsApp) e os caixas, com o botão <strong>Novo caixa</strong>. Toda loja nasce com o Caixa 1.
          A validade do orçamento começa em 7 dias.
        </p>
      </Chamada>

      <Titulo>As quatro funções da Equipe</Titulo>
      <p>
        Em <Link className="underline" href={`${B}/equipe`}>Equipe</Link>, clique em <strong>Cadastrar pessoa</strong> e
        escolha a <strong>Função</strong>. Gestor, Vendedor e Caixa precisam de pelo menos uma loja.
      </p>
      <Lista
        itens={[
          <><strong>Gerente geral</strong>: cuida de tudo, em todas as lojas.</>,
          <><strong>Gestor</strong>: comanda as lojas dele.</>,
          <><strong>Vendedor</strong>: vende no balcão e só faz o que você ligar nas chaves.</>,
          <><strong>Caixa</strong>: recebe o pagamento, recebe fiado e opera o caixa. Não tem chave. Em cada venda, ele pode escolher o vendedor que atendeu, ou deixar sem vendedor.</>,
        ]}
      />
      <Chamada tipo="atencao">
        <p>
          Basta uma pessoa ativa com a função Caixa ligada a uma loja para mudar a regra do turno nela. A partir daí, só quem abriu o
          caixa ou o Gestor da loja faz sangria e encerra aquele turno. Na loja sem ninguém com a função Caixa, qualquer
          pessoa da loja abre, faz sangria e encerra.
        </p>
      </Chamada>

      <p>
        No <strong>Início</strong>, o cartão <strong>Primeiros passos</strong> fica por último, depois de{" "}
        <strong>Precisa de você</strong>, dos números do dia e dos <strong>Atalhos</strong>. Ele só aparece enquanto há
        pendência.
      </p>
      <Figura id="inicio-primeiros-passos" />

      <Titulo>Por onde começar</Titulo>
      <Passos
        itens={[
          <>Siga os <Link className="underline" href={`${B}/primeiros-passos`}>Primeiros passos</Link>.</>,
          <>Cadastre a <Link className="underline" href={`${B}/equipe`}>Equipe</Link>.</>,
          <>Cadastre os <Link className="underline" href={`${B}/produtos`}>produtos</Link> e ponha o preço em cada loja.</>,
          <>Lance a primeira <Link className="underline" href={`${B}/compras`}>compra</Link> ou o estoque inicial.</>,
          <>Em <Link className="underline" href={`${B}/configuracoes`}>Configurações</Link>, preencha o cabeçalho de cada loja e envie o logo. É o que sai no papel da venda e do orçamento.</>,
        ]}
      />

      <Chamada tipo="dica">
        <p>Para treinar um Vendedor novo, imprima o <Link className="underline" href={`${B}/vendedor-imprimir`}>Guia do Vendedor</Link> e deixe junto do balcão.</p>
      </Chamada>

      <Titulo>Quem pode o quê</Titulo>
      <TabelaDePermissoes />
    </div>
  );
}

export function ParteGestor() {
  return (
    <div className="space-y-4">
      <p>
        Você é Gestor. Comanda a sua loja (ou as suas lojas): o Dono confia a você o preço, o estoque, o caixa e as
        despesas. Você enxerga só as lojas em que foi cadastrado.
      </p>

      <Titulo>O que você faz no dia a dia</Titulo>
      <Lista
        itens={[
          <>Confere o <Link className="underline" href={`${B}/estoque`}>estoque</Link> e manda repor o que está acabando.</>,
          <>Lança <Link className="underline" href={`${B}/compras`}>compras</Link> e envia <Link className="underline" href={`${B}/transferencias`}>transferências</Link> para outras lojas.</>,
          <>Recebe a mercadoria bipando a nota: em Compras, <strong>Bipar nota</strong>. Veja <Link className="underline" href={`${B}/notas-recebidas#bipar-na-loja`}>Bipar na loja e receber</Link>.</>,
          <>Resolve a transferência que chegou a menos (ela fica aguardando você).</>,
          <>Cancela venda e acompanha o <Link className="underline" href={`${B}/caixa`}>caixa</Link>.</>,
          <>Autoriza desconto acima do limite da loja: o vendedor clica em <strong>Pedir autorização do gestor</strong>, escolhe você, e você digita o seu PIN. Cadastre o PIN em Configurações &gt; Minha senha (de 4 a 6 números, com a senha de entrada). A autorização vale 15 minutos, naquela loja, até aquele percentual; cinco PINs errados travam as suas tentativas por 15 minutos.</>,
          <>Cuida das contas e das <Link className="underline" href={`${B}/a-pagar#despesas-fixas`}>despesas</Link> (Financeiro &gt; A pagar) e olha o <Link className="underline" href={`${B}/estatisticas#resultado`}>resultado</Link> da loja (Estatísticas, aba Resultado).</>,
          <>Abre <Link className="underline" href={`${B}/estatisticas#vendas`}>Estatísticas, aba Vendas</Link>, para ver quem vendeu o quê no período e os produtos parados. A loja é a do topo (com mais de uma loja, ela começa em <strong>Todas</strong>, as suas) e o período se escolhe em <strong>Hoje</strong>, <strong>7 dias</strong>, <strong>Este mês</strong>, <strong>Mês passado</strong> ou <strong>Escolher datas</strong>.</>,
          <>Acompanha os <Link className="underline" href={`${B}/orcamento`}>Orçamentos</Link> abertos e vencidos da loja.</>,
          <>Libera o fiado de um cliente bloqueado, para uma venda, na ficha dele (<strong>Liberar fiado hoje</strong>). O Caixa e o Vendedor não liberam. Acordo de fiado em parcelas não é do Gestor: é do Dono e do Financeiro.</>,
        ]}
      />

      <Titulo>O dinheiro que o caixa entrega a você</Titulo>
      <p>
        A sangria e o malote entram na hora em <strong>Com a gerência</strong> (ou na conta bancária, quando a sangria foi
        para o banco). Só na loja com <strong>Pedir confirmação de quem recebe o dinheiro</strong> marcado eles ficam em{" "}
        <strong>Aguardando o gerente</strong>, na tela Caixa, até você confirmar o que recebeu, e o Meu Dia avisa. A coluna{" "}
        <strong>Destino</strong> diz para onde vai. Quem tem o Financeiro também confirma. Você marca essa opção no cadastro da
        loja, em <Link className="underline" href={`${B}/configuracoes#confirmacao-da-sangria`}>Configurações</Link>.
      </p>
      <p>
        Sangria errada se desfaz no botão <strong>Desfazer</strong> da lista <strong>Sangrias deste turno</strong>. Você
        desfaz as da sua loja, com o turno aberto e o dinheiro ainda no destino, enquanto ela estiver como{" "}
        <strong>Entrou na hora</strong> ou <strong>Aguardando</strong>. Depois que alguém confirma o recebimento, não se
        desfaz mais.
      </p>
      <Passos
        itens={[
          <>Abra <strong>Caixa</strong>, na aba <strong>Gavetas</strong>, e ache <strong>Aguardando o gerente</strong>.</>,
          <>Na linha da entrega, clique em <strong>Confirmar</strong>.</>,
          <>Conte as notas e digite em <strong>Valor recebido (R$)</strong>.</>,
          <>Se não bater com o entregue, escreva o motivo em <strong>Observação</strong>. Ele é obrigatório.</>,
          <>Clique em <strong>Confirmar o recebimento</strong>. A diferença entra no resultado como Diferença de caixa.</>,
        ]}
      />
      <p>
        O botão <strong>Relatório do turno</strong>, na mesma linha, mostra o fechamento daquele caixa. Para levar o
        dinheiro da gerência ao banco, use <strong>Transferir dinheiro</strong>, na aba <strong>Transferências</strong> do Caixa. O passo a passo está em{" "}
        <Link className="underline" href={`${B}/caixa`}>Caixa</Link>.
      </p>
      <Figura id="caixa-entregas" />

      <Titulo>O turno dos outros</Titulo>
      <Lista
        itens={[
          "Se alguém foi embora sem encerrar, você encerra o turno dele: conta o dinheiro, informa o malote e deixa o troco.",
          "Você também faz sangria no turno que outra pessoa abriu.",
          <>Na abertura, quem está no balcão pode pedir um <strong>Reforço da gerência (R$)</strong>. O valor sai de Com a gerência e entra no caixa, e o Troco contado já inclui o reforço. Se a gerência não tem esse dinheiro, o sistema recusa: “Não há dinheiro suficiente para isso.”</>,
        ]}
      />

      <Titulo>O que você não pode</Titulo>
      <Lista
        itens={[
          "Criar ou arquivar loja, nem mexer nas contas bancárias.",
          "Mudar a composição e os percentuais do produto.",
          "Ver as vendas, o caixa, as Estatísticas e o resultado das outras lojas. O estoque delas você pode olhar, só olhar.",
          "Liberar estoque negativo.",
          "Mudar, em Configurações, a impressão, a validade do orçamento, os rodapés e o logo. Isso é do Dono e do Gerente geral. O cabeçalho da sua loja e o Novo caixa você muda.",
          "Usar a Equipe. Se um Vendedor precisa de mais permissão, peça ao Dono.",
        ]}
      />

      <Chamada tipo="saiba">
        <p>
          Sua função vale em todas as suas lojas. Ninguém é Gestor numa loja e Vendedor em outra. Seu menu mostra só o
          Meu Empório (com o Histórico, para o Gestor), o Meu Dia, as Calculadoras, o Manual e o seu perfil. Os clientes e os fornecedores ficam dentro do Meu Empório, em Clientes e Fornecedores.
        </p>
      </Chamada>

      <Figura id="estoque-por-loja" />

      <Titulo>Quem pode o quê</Titulo>
      <TabelaDePermissoes />
    </div>
  );
}

export function ParteVendedor() {
  return (
    <div className="space-y-4">
      <p>
        Você é Vendedor. O seu trabalho é o balcão: vender, orçar, receber o fiado, cuidar do caixa e receber a
        mercadoria que chega. Se quiser um resumo de uma folha, abra o{" "}
        <Link className="underline" href={`${B}/vendedor-imprimir`}>Guia do Vendedor para imprimir</Link>.
      </p>

      <Titulo>O que você faz no dia a dia</Titulo>
      <Lista
        itens={[
          <><Link className="underline" href={`${B}/vender`}>Vende</Link> em dinheiro, PIX, cartão, cheque ou fiado.</>,
          <>Faz orçamento para o cliente levar no papel, e fatura quando ele volta.</>,
          <><Link className="underline" href={`${B}/fiado`}>Recebe o fiado</Link> quando o cliente volta para pagar.</>,
          <>Abre o <Link className="underline" href={`${B}/caixa`}>caixa</Link> com o troco, faz sangria, confere quando quiser e encerra no fim do turno.</>,
          <>Recebe a compra e a transferência que chegam na loja. Com a nota impressa na mão, clique em <strong>Bipar nota</strong>, em Compras, e bipe o código de barras: veja <Link className="underline" href={`${B}/notas-recebidas#bipar-na-loja`}>Bipar na loja e receber</Link>.</>,
          <>Olha o estoque, as vendas e o caixa da sua loja.</>,
        ]}
      />

      <Titulo>Na venda: o cliente e o vendedor</Titulo>
      <Lista
        itens={[
          <>Toda venda tem cliente. O balcão já começa com o <strong>Consumidor final</strong>, para quem não quer se identificar. Para outro cliente, clique em <strong>Trocar</strong> (ou aperte F4), no campo <strong>Cliente</strong>, e busque pelo nome, pelo CPF ou CNPJ ou pelo telefone. Para corrigir o cadastro do cliente escolhido, clique em <strong>Editar</strong>, ao lado dele.</>,
          <>O Consumidor final não compra fiado nem paga em cheque: ao escolher essas formas de pagamento, a janela de clientes abre sozinha. Escolha o cliente de verdade ou, na janela, clique em <strong>Não achou? Cadastrar novo</strong>.</>,
          <>Se aparecer <strong>Cadastro incompleto</strong>, clique em <strong>Completar cadastro</strong>. A venda passa assim mesmo, mas o orçamento não.</>,
          <>O campo <strong>Vendedor</strong> é opcional. Se o seu usuário está ligado a um vendedor do cadastro, ele já vem com o seu nome. Se outro colega atendeu o cliente, escolha o nome dele, ou deixe <strong>Sem vendedor</strong>.</>,
          <>Se a mercadoria vai sair da loja, marque <strong>Pedido para entrega</strong> e escolha o endereço. Veja <Link className="underline" href={`${B}/entrega`}>Pedido para entrega e romaneio</Link>.</>,
          <>No fim, clique em <strong>Fechar a venda</strong>.</>,
        ]}
      />

      <Titulo>Imprimir a venda</Titulo>
      <Passos
        itens={[
          <>Depois de fechar a venda, clique em <strong>Imprimir A4</strong> (folha) ou em <strong>Imprimir cupom</strong> (bobina).</>,
          <>O papel abre numa aba nova. Clique em <strong>Imprimir</strong>.</>,
          <>Para guardar em PDF, escolha <strong>Salvar como PDF</strong> no lugar da impressora.</>,
          <>Para imprimir de novo depois, abra a venda em <strong>Vendas</strong>. Os mesmos dois botões estão lá.</>,
        ]}
      />
      <p>O papel diz “sem valor fiscal”: ele não é nota fiscal.</p>

      <Titulo>Orçamento</Titulo>
      <p>
        O passo a passo completo está em <Link className="underline" href={`${B}/orcamento`}>Orçamento</Link>.
      </p>
      <Passos
        itens={[
          <>Em <strong>Vender</strong>, toque em <strong>Orçamento</strong>, no alto da tela.</>,
          "Monte os itens como numa venda: produto e quantidade. O preço do item vem da tabela da loja e você pode subi-lo no campo do preço (acréscimo); para vender por menos, use o desconto. Num mesmo item vale um ou outro. O desconto vai em Desconto (%) na linha ou em Desconto no total (R$), que fica logo depois dos itens, no mesmo limite da loja; acima dele, use Pedir autorização do gestor.",
          "O cliente já começa como Consumidor final, para quem não quer se identificar. Para outro, clique em Trocar e busque pelo nome, pelo CPF ou CNPJ ou pelo pedaço do telefone. Para o orçamento bastam o nome e o telefone do cliente; o que falta para a venda aparece num aviso depois de salvar.",
          <>Clique em <strong>Salvar orçamento</strong>. Ele ganha um número e a data <strong>Válido até</strong>.</>,
          <>Imprima com <strong>Imprimir A4</strong> ou <strong>Imprimir cupom</strong> e entregue ao cliente.</>,
        ]}
      />
      <p>
        O orçamento não tira do estoque nem reserva mercadoria. Quando o cliente voltar, fique em <strong>Venda</strong>,
        digite o número em <strong>Orçamento nº</strong> e clique em <strong>Carregar</strong>. Os itens entram na venda.
        Dentro da validade, a venda mantém o preço e o desconto orçados. Depois da validade, vale o preço de hoje do
        cadastro. Na lista <Link className="underline" href={`${B}/orcamento`}>Orçamentos</Link> você busca pelo telefone,
        CPF, CNPJ, nome ou número.
      </p>

      <Titulo>O seu turno no caixa</Titulo>
      <Lista
        itens={[
          <>Toda venda cai num caixa aberto. Com o caixa fechado, a faixa do caixa, no alto do balcão, mostra o botão <strong>Abrir o caixa</strong> (ou pede para escolher o caixa). Conte o troco e abra ali mesmo. Se foi o Fechar a venda que parou no caixa fechado, a venda fecha sozinha assim que o caixa abre.</>,
          <>Muito dinheiro no caixa? Em <strong>Caixa</strong>, na aba <strong>Gavetas</strong>, clique em <strong>Sangria</strong>. Escolha para onde vai e leve as notas ao destino.</>,
          <>No fim do turno, clique em <strong>Encerrar</strong>: conte, separe o malote e deixe o troco. Imprima o relatório e leve junto com o malote.</>,
          <>Se a loja tem alguém com a função Caixa, a sangria e o encerramento são de quem abriu o caixa ou do Gestor.</>,
        ]}
      />

      <Titulo>O que você não pode</Titulo>
      <Lista
        itens={[
          "Cancelar venda ou mudar o preço (o preço é o do cadastro, e só o Gestor ou o Dono o mudam).",
          "Dar desconto acima do limite sozinho. Clique em Pedir autorização do gestor: o gestor da loja digita o PIN dele e libera.",
          "Confirmar a sangria e o malote que chegam ao gerente.",
          "Ver Hoje, A receber, A pagar, Aprovações, Estatísticas, Configurações e Histórico. Do grupo Financeiro, você abre só o Caixa.",
          "Enviar transferência ou resolver uma que chegou a menos.",
          "Ver o estoque das outras lojas.",
        ]}
      />

      <Chamada tipo="atencao">
        <p>
          Algumas coisas o Dono pode liberar só para você: devolver e trocar, lançar compra, fazer contagem, registrar
          perda, depositar cheque e cadastrar produto. Também pode liberar a chave <strong>Registrar uso de material</strong>,
          que vem desmarcada. Se o botão não aparece ou o sistema recusa, é porque essa permissão está desligada. Peça ao Dono.
        </p>
      </Chamada>

      <Figura id="balcao-venda" />

      <Titulo>Quando o sistema recusa</Titulo>
      <p>
        A recusa vem escrita embaixo do campo que precisa mudar, em letras vermelhas. Leia a frase: ela diz o que
        fazer. Se não resolver, olhe as <Link className="underline" href={`${B}/perguntas`}>Perguntas frequentes</Link>.
      </p>

      <Titulo>Quem pode o quê</Titulo>
      <TabelaDePermissoes />
    </div>
  );
}

export function ParteCaixa() {
  return (
    <div className="space-y-4">
      <p>
        Você é Caixa. Recebe o pagamento do cliente, recebe o fiado e cuida do dinheiro do seu turno: abre o caixa,
        faz sangria e encerra. Seu menu no Meu Empório mostra só <strong>Vender</strong>, <strong>Vendas</strong>,{" "}
        <strong>Clientes</strong>, <strong>Fiado</strong> e <strong>Caixa</strong>. Você não tem Início: ao abrir o
        Meu Empório, já cai em Vender.
      </p>

      <Titulo>Abrir o caixa</Titulo>
      <Passos
        itens={[
          <>Abra <strong>Caixa</strong>, na aba <strong>Gavetas</strong>. Em <strong>Caixas de cada loja</strong>, ache o seu caixa (Caixa 1, Caixa 2) e clique em <strong>Abrir</strong>.</>,
          <>Se falta troco, peça o reforço ao gerente e digite em <strong>Reforço da gerência (R$)</strong>. Ponha o reforço na gaveta. É opcional.</>,
          <>Conte tudo e digite em <strong>Troco contado (R$)</strong>: o troco do turno anterior mais o reforço, se houver. A tela mostra quanto o sistema espera.</>,
          <>Se o contado não bate com o esperado, escreva o motivo em <strong>Motivo da diferença</strong>.</>,
          <>Clique em <strong>Abrir o caixa</strong>.</>,
        ]}
      />
      <p>
        Com o caixa fechado, a faixa do caixa, no alto do balcão, mostra o botão <strong>Abrir o caixa</strong> (ou pede
        para escolher o caixa em <strong>Escolha o caixa a abrir</strong>). Abra ali mesmo. A venda continua com os
        mesmos itens.
      </p>

      <Titulo>Receber uma venda</Titulo>
      <Passos
        itens={[
          <>Abra <strong>Vender</strong> e confira a loja.</>,
          "Busque o produto pelo nome, pela marca ou pelo código e toque nele. Confira a quantidade e o preço, que vem do cadastro da loja. Se o produto não tem preço na loja, ele não vende: chame o Gestor.",
          <>Se o cliente tiver desconto, preencha <strong>Desconto (%)</strong> na linha ou <strong>Desconto no total (R$)</strong>. Passou do limite da loja? Clique em <strong>Pedir autorização do gestor</strong>, e o gestor digita o PIN dele. Um item de preço R$ 0,00 sai como <strong>Brinde</strong>.</>,
          <>Confira o <strong>Cliente</strong>. O balcão já começa com o Consumidor final, que não compra fiado nem paga em cheque. Para outro cliente, clique em <strong>Trocar</strong> (F4).</>,
          <>Escolha como o cliente paga, em <strong>Pagamento</strong>.</>,
          <>Escolha o <strong>Vendedor</strong> que atendeu o cliente. É uma fileira de botões com o nome de cada um: clique no nome, ou aperte F8 e o número dele. O campo é opcional: sem escolha, a venda sai sem vendedor, e ele volta vazio a cada venda.</>,
          <>Clique em <strong>Fechar a venda</strong>. Depois, se o cliente quiser o papel, clique em <strong>Imprimir A4</strong> ou <strong>Imprimir cupom</strong>.</>,
        ]}
      />
      <Figura id="balcao-cliente-vendedor" />

      <Titulo>Faturar um orçamento</Titulo>
      <Passos
        itens={[
          <>Em <strong>Vender</strong>, digite o número que está no papel do cliente em <strong>Orçamento nº</strong> e clique em <strong>Carregar</strong>.</>,
          "Os itens e o cliente entram na venda. O vendedor é o do orçamento: você não precisa escolher.",
          "Leia os avisos na faixa do orçamento: preço que mudou, orçamento vencido ou estoque que falta.",
          <>Escolha o pagamento e clique em <strong>Fechar a venda</strong>.</>,
        ]}
      />
      <p>
        Você também pode montar e salvar um orçamento, tocando em <strong>Orçamento</strong> no alto de Vender. Ao salvar,
        você também escolhe o <strong>Vendedor</strong> que atendeu. A lista de
        Orçamentos não é sua: para achar um orçamento, peça o número ao cliente. Os avisos e o preço que vale estão em{" "}
        <Link className="underline" href={`${B}/orcamento`}>Orçamento</Link>.
      </p>

      <Titulo>Mudar a entrega de uma venda fechada</Titulo>
      <p>
        Se o cliente muda de ideia depois do pagamento, abra a venda de hoje em <strong>Vendas</strong>, clique em{" "}
        <strong>Mudar</strong>, na seção <strong>Pedido para entrega</strong>, e marque, desmarque ou troque o endereço. O
        botão aparece nas vendas da sua loja. O passo a passo, o romaneio e as recusas estão em{" "}
        <Link className="underline" href={`${B}/entrega`}>Pedido para entrega e romaneio</Link>.
      </p>

      <Titulo>Receber fiado</Titulo>
      <p>
        Abra <strong>Fiado</strong>, ache o nome do cliente e clique em <strong>Receber</strong>. Em dinheiro, o valor entra
        no seu caixa aberto; em PIX, entra na conta marcada em <strong>Conta do PIX</strong>, que vem com a conta PIX da loja.
      </p>

      <Titulo>Sangria: tirar o excesso de dinheiro</Titulo>
      <Passos
        itens={[
          <>Em <strong>Caixa</strong>, na aba <strong>Gavetas</strong>, na linha do seu caixa, clique em <strong>Sangria</strong>.</>,
          <>Digite o <strong>Valor retirado (R$)</strong>. A sangria não passa do que está no caixa.</>,
          <>Em <strong>Para onde vai</strong>, escolha <strong>Gerência da loja</strong>, uma conta bancária da empresa da loja (para depositar) ou <strong>Outra gaveta</strong> (para passar troco a outro caixa aberto).</>,
          <>Clique em <strong>Registrar sangria</strong> e leve as notas ao destino.</>,
        ]}
      />
      <p>
        O dinheiro sai do caixa e entra no destino na hora. Só na loja que pede confirmação ele fica aguardando o gerente
        (ou o Financeiro) confirmar o que recebeu. Errou? Em <strong>Sangrias deste turno</strong>, clique em{" "}
        <strong>Desfazer</strong>, com o turno ainda aberto. Sangria que alguém já confirmou não se desfaz. Para outra gaveta, o dinheiro vai sempre na hora, e para
        devolver você passa de volta. Para conferir o caixa no meio do turno, sem encerrar, clique em{" "}
        <strong>Conferir</strong>.
      </p>

      <Titulo>Encerrar o turno</Titulo>
      <Passos
        itens={[
          <>Em <strong>Caixa</strong>, na aba <strong>Gavetas</strong>, na linha do seu caixa, clique em <strong>Encerrar</strong>.</>,
          <>Conte todo o dinheiro e digite em <strong>Valor contado (R$)</strong>.</>,
          <>Se o contado não bate com o esperado, escreva o motivo em <strong>Motivo da diferença</strong>.</>,
          <>Digite em <strong>Malote (R$)</strong> o que vai para o gerente. O resto fica na gaveta como troco do próximo turno. O malote não passa do que foi contado.</>,
          <>Clique em <strong>Encerrar o turno</strong>.</>,
          <>Imprima o fechamento em <strong>Relatório A4</strong> ou <strong>Relatório na bobina</strong> e leve junto com o malote.</>,
        ]}
      />
      <Figura id="caixa-encerrar" />

      <Chamada tipo="atencao">
        <p>
          Só quem abriu o caixa, ou o Gestor da loja, faz sangria e encerra aquele turno. Se o colega foi embora sem
          encerrar, chame o Gestor. O Meu Dia avisa quando um caixa está aberto desde um dia anterior.
        </p>
      </Chamada>

      <Figura id="caixa-gaveta" />

      <Titulo>O que você não pode</Titulo>
      <Lista
        itens={[
          "Abrir Produtos, Estoque, Compras, Transferências e Lojas. No balcão você busca o produto e vê o preço, e só.",
          "Devolver, trocar ou cancelar uma venda. Chame o Gestor.",
          "Ver a lista de Orçamentos.",
          "Ver as vendas de dias anteriores. Em Vendas aparecem só as de hoje.",
          "Dar desconto acima do limite da loja sozinho: o gestor autoriza com o PIN dele, em Pedir autorização do gestor.",
          "Ver A pagar, Estatísticas, Equipe, Configurações e Histórico.",
        ]}
      />

      <Titulo>Quando o sistema recusa</Titulo>
      <Lista
        itens={[
          <>“Escolha um vendedor da lista.”: o vendedor escolhido foi arquivado ou não existe mais. Escolha outro no campo <strong>Vendedor</strong>, ou deixe <strong>Sem vendedor</strong>.</>,
          <>“Só quem abriu o caixa ou o gestor da loja encerra este turno.” ou “Só quem abriu o caixa ou o gestor da loja faz sangria neste turno.”: o turno é de outra pessoa. Chame o Gestor.</>,
          <>“O malote não pode passar do que foi contado.”: diminua o malote. O que sobra fica de troco.</>,
          <>“Não há dinheiro suficiente para isso.”: a sangria passou do que está no caixa, ou o reforço passou do que está com a gerência.</>,
        ]}
      />
      <p>
        Para as outras recusas, olhe as <Link className="underline" href={`${B}/perguntas`}>Perguntas frequentes</Link>.
      </p>

      <Titulo>Quem pode o quê</Titulo>
      <TabelaDePermissoes />
    </div>
  );
}
