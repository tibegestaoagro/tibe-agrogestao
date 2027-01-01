import Link from "next/link";
import { Chamada } from "../_components/chamada";
import { Figura } from "../_components/figura";
import { Subtitulo, Tarefa } from "../_components/tarefa";
import { BASE_DO_EMPORIO } from "./indice";

const B = BASE_DO_EMPORIO;

/** Gestão de Máquinas: a ficha de cada máquina, o custo somado, a venda e a troca. */
export function ParteDeMaquinasUsadas() {
  return (
    <div className="space-y-2">
      <p>
        Cada máquina ou implemento usado tem a sua <strong>ficha</strong>, que soma o custo dela: a compra, o frete e a
        reforma. Na venda, é esse o custo que entra no resultado, e a ficha mostra quanto sobrou. A tela fica em{" "}
        <strong>Meu Empório</strong>, em <strong>Gestão de Máquinas</strong>, no menu principal, logo depois do grupo Compras. O Caixa não a abre.
        Cadastrar, lançar custo e mexer nos anexos é de quem tem a permissão <strong>Lançar compra</strong> na loja da
        máquina. O preço de venda é do gestor da loja.
      </p>

      <Subtitulo id="lista">A lista e a ficha</Subtitulo>
      <Tarefa
        paraQueServe="Ver as máquinas que estão no pátio, quanto dinheiro está parado nelas e abrir a ficha de uma."
        passos={[
          <>Abra <strong>Gestão de Máquinas</strong>. A lista segue a <strong>Loja</strong> do topo. No alto, <strong>Máquinas em estoque</strong> e <strong>Capital a custo</strong> somam só as que ainda não foram vendidas.</>,
          <>Use <strong>Todas</strong>, <strong>Em reforma</strong>, <strong>Disponível</strong> ou <strong>Vendida</strong> para filtrar.</>,
          <>Cada máquina mostra o custo, o preço de venda e os dias em estoque. Os avisos <strong>Aguardando a nota</strong>, <strong>Compra a receber</strong> e <strong>Custo acima do preço</strong> aparecem quando for o caso.</>,
          <>Toque na máquina para abrir a ficha, com a <strong>Entrada</strong>, os <strong>Custos da reforma</strong>, as fotos e os <strong>Dados</strong>. Antes da venda, a ficha mostra o <strong>Custo somado</strong>, o <strong>Preço de venda</strong> e a <strong>Margem no preço de hoje</strong>.</>,
          <>Na ficha, <strong>Marcar como disponível</strong> ou <strong>Voltar para reforma</strong> muda a situação, e <strong>Editar</strong> corrige os dados e o preço.</>,
        ]}
      >
        <Figura id="maquinas-lista" />
        <Figura id="maquina-ficha" />
      </Tarefa>

      <Subtitulo id="cadastrar">Cadastrar a máquina</Subtitulo>
      <Tarefa
        paraQueServe="Abrir a ficha da máquina e registrar como ela entrou, para o custo começar certo."
        passos={[
          <>Em <strong>Gestão de Máquinas</strong>, clique em <strong>Nova máquina</strong>.</>,
          <>Escolha a <strong>Loja</strong> (a máquina fica nela até ser vendida), o <strong>Tipo</strong>, a <strong>Marca</strong> e o <strong>Modelo</strong>. Se quiser, preencha <strong>Ano</strong>, <strong>Horímetro</strong> e <strong>Série ou chassi</strong>.</>,
          <>Em <strong>Situação</strong>, escolha <strong>Em reforma</strong> ou <strong>Disponível</strong>. Só a máquina Disponível pode ser vendida.</>,
          <>O <strong>Preço de venda (R$)</strong> é o mesmo que aparece no Vender. Pode ficar para depois.</>,
          <>Em <strong>Como a máquina entrou</strong>, escolha <strong>Comprei agora</strong>, <strong>Aguardando a nota</strong> ou <strong>Já era nossa</strong> (veja abaixo).</>,
          <>Clique em <strong>Cadastrar máquina</strong>. A ficha abre, e a máquina ganha um código, como <strong>MAQ-000012</strong>, que vai no nome dela: Trator Massey MF 275 2010 (MAQ-000012).</>,
        ]}
      >
        <Figura id="maquina-cadastrar" />
      </Tarefa>
      <Tarefa
        paraQueServe="Comprei agora: lançar a compra, o estoque e o pagamento junto com a ficha."
        passos={[
          <>Escolha o <strong>Fornecedor</strong> (de quem você comprou) e a <strong>Data da compra</strong>.</>,
          <>Deixe marcado <strong>A máquina já chegou</strong> se ela já está na loja.</>,
          <>Digite o <strong>Valor da máquina (R$)</strong> e o <strong>Frete (R$)</strong>. O frete entra no custo da máquina.</>,
          <>Em <strong>Forma de pagamento</strong>, diga como pagou, como em <Link className="underline" href={`${B}/compras`}>Comprar e receber</Link>.</>,
        ]}
        problemas={[
          {
            quando: "A máquina ainda não chegou",
            fazer: <>Desmarque A máquina já chegou. A ficha mostra Compra a receber. Quando ela chegar, abra <Link className="underline" href={`${B}/compras`}>Compras</Link> e clique em Receber.</>,
          },
          {
            quando: "O painel avisa que o saldo da conta vai ficar negativo",
            fazer: "Nada foi gravado. Se for isso mesmo, clique em Confirmar mesmo assim.",
          },
        ]}
      />
      <Tarefa
        paraQueServe="Aguardando a nota: cadastrar a máquina agora e deixar a entrada para quando a nota for lançada."
        passos={[
          <>Cadastre a máquina escolhendo <strong>Aguardando a nota</strong>. A ficha mostra <strong>Aguardando a nota</strong>.</>,
          <>Quando a nota chegar, abra <Link className="underline" href={`${B}/notas-recebidas`}>Notas recebidas</Link> e lance a nota na mesma loja da máquina. Quem lança é o Dono, o Gerente geral ou o Financeiro.</>,
          <>No item da máquina, escolha o destino <strong>Mercadoria</strong> e, em <strong>Produto</strong>, o nome da máquina com o código MAQ.</>,
          <>Clique em <strong>Lançar nota</strong>. A ficha passa a mostrar a compra como entrada.</>,
        ]}
        problemas={[
          {
            quando: "A máquina não aparece em Produto",
            fazer: "Ela só aparece na nota da loja dela, e só enquanto não tiver entrada. Confira a loja escolhida na nota.",
          },
        ]}
      />
      <Tarefa
        paraQueServe="Já era nossa: para a máquina que estava no pátio antes. Você só informa quanto ela custou."
        passos={[
          <>Escolha <strong>Já era nossa</strong>.</>,
          <>Preencha <strong>Data em que foi comprada</strong> e <strong>Quanto custou (R$)</strong>, que é o valor da compra da máquina.</>,
          <>Cadastre. Nada vai para o A pagar. Se o valor ou a data saíram errados, corrija em <strong>Editar</strong>, até a venda.</>,
        ]}
      >
        <Chamada tipo="atencao">
          <p>
            Não some neste valor a reforma que já foi lançada como despesa: ela já pesou no resultado do mês dela, e
            contaria duas vezes. Para levar essa despesa para o custo da máquina, use <strong>Ligar conta já lançada</strong>,
            na ficha.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="reforma">Lançar a reforma</Subtitulo>
      <p>
        Na ficha, em <strong>Custos da reforma</strong>, há três botões. Use um só para cada gasto. Entra aqui o que foi
        gasto para deixar a máquina pronta: peça, serviço de oficina, pneu, pintura. Mão de obra da equipe, juros e
        comissão não entram.
      </p>
      <Tarefa
        paraQueServe="Peça do estoque: a peça que já está na loja vai para a máquina."
        passos={[
          <>Clique em <strong>Peça do estoque</strong> e escolha a <strong>Peça</strong>. A tela mostra o saldo e o custo dela.</>,
          <>Se o produto tem embalagem fechada, diga em <strong>Como saiu</strong> se foi fechada ou avulsa.</>,
          <>Preencha a <strong>Quantidade</strong>, a <strong>Data</strong> e, se quiser, a <strong>Descrição</strong>.</>,
          <>Clique em <strong>Lançar peça</strong>. A peça sai do estoque da loja e o custo dela entra na máquina. Nada vai para o A pagar.</>,
        ]}
        problemas={[
          {
            quando: "“Este produto está sem custo no estoque.”",
            fazer: "Informe o custo do produto no estoque antes de lançar na máquina.",
          },
          {
            quando: "“Saldo insuficiente”",
            fazer: <>Confira o saldo em <Link className="underline" href={`${B}/estoque`}>Estoque</Link>. Se a peça existe na prateleira, lance a compra ou faça a contagem.</>,
          },
        ]}
      />
      <Tarefa
        paraQueServe="Custo com conta a pagar: peça comprada direto para a máquina, serviço de oficina, pneu ou pintura."
        passos={[
          <>Clique em <strong>Custo com conta a pagar</strong>. Em <strong>O que é</strong>, escolha <strong>Peça comprada</strong>, <strong>Serviço de oficina</strong>, <strong>Pneu</strong>, <strong>Pintura</strong> ou <strong>Outro</strong>.</>,
          <>Escolha o <strong>Fornecedor</strong> e preencha <strong>Descrição</strong>, <strong>Valor (R$)</strong>, <strong>Vencimento</strong> e <strong>Data do custo</strong>.</>,
          <>Clique em <strong>Lançar custo</strong>. A conta entra no <Link className="underline" href={`${B}/a-pagar`}>A pagar</Link>, onde é paga como qualquer outra, e soma no custo da máquina. Ela não entra como despesa do mês.</>,
        ]}
      />
      <Tarefa
        paraQueServe="Ligar conta já lançada: a peça ou o serviço que já entrou pelas Notas recebidas ou pelo A pagar."
        passos={[
          <>Clique em <strong>Ligar conta já lançada</strong>. Busque por fornecedor, número ou valor e escolha a <strong>Conta</strong>. Só aparecem contas avulsas desta loja, em aberto ou pagas. Compra de mercadoria e despesa fixa não entram.</>,
          <>Se a nota foi parcelada, as parcelas vão todas juntas, e a tela mostra quantas são e o total.</>,
          <>Em <strong>O que é</strong>, escolha o tipo, confira a <strong>Data do custo</strong> e clique em <strong>Ligar conta</strong>.</>,
          <>A conta deixa de ser despesa do mês e passa a ser custo da máquina.</>,
        ]}
        problemas={[
          {
            quando: "A conta não aparece na lista",
            fazer: "Ela pode ser de outra loja, de compra de mercadoria, de despesa fixa, estar cancelada ou já ligada a outra máquina. Peça comprada como mercadoria está no estoque: use Peça do estoque.",
          },
          {
            quando: "O lançamento é recusado por causa de mês fechado",
            fazer: <>O mês do vencimento ou do pagamento da conta, ou a data do custo, já foi fechado. Veja <Link className="underline" href={`${B}/dinheiro#fechamento-do-mes`}>Fechamento do mês</Link>.</>,
          },
        ]}
      />
      <Tarefa
        paraQueServe="Desfazer um custo lançado errado, antes da venda."
        passos={[
          <>Na linha do custo, clique em <strong>Desfazer</strong>, leia o que vai acontecer e clique em <strong>Desfazer custo</strong>.</>,
          <><strong>Peça do estoque</strong>: a peça volta para o estoque da loja.</>,
          <><strong>Conta criada pela ficha</strong>: a conta a pagar é cancelada junto.</>,
          <><strong>Conta ligada</strong>: nada é cancelado. Ela sai da máquina e volta ao centro de custo de antes (se ele não existir mais, vai para <strong>A classificar</strong>). Parcelas da mesma nota saem juntas.</>,
          <>O que foi desfeito fica em <strong>Lançamentos desfeitos</strong>, no fim da lista.</>,
        ]}
        problemas={[
          {
            quando: "A linha não tem o botão Desfazer e diz “Para desfazer, estorne o pagamento no A pagar.”",
            fazer: <>A conta já foi paga. Estorne o pagamento no <Link className="underline" href={`${B}/a-pagar#estornar`}>A pagar</Link>: o botão volta na ficha.</>,
          },
        ]}
      />

      <Subtitulo id="anexos">Fotos e documentos</Subtitulo>
      <Tarefa
        paraQueServe="Guardar na ficha as fotos da máquina e os documentos dela."
        passos={[
          <>Na ficha, em <strong>Fotos e documentos</strong>, clique em <strong>Enviar fotos ou PDF</strong>. Aceita foto JPEG, PNG ou WEBP e PDF, até 10 MB cada. Dá para escolher vários.</>,
          <>Espere o envio terminar sem fechar a tela. Se um arquivo falhar, a tela diz qual, e às vezes oferece <strong>Tentar de novo</strong>.</>,
          <>Toque na foto ou no nome do documento para abrir. <strong>Apagar</strong> tira o arquivo, sem volta.</>,
          <>Os anexos continuam valendo depois da venda: dá para enviar e apagar.</>,
        ]}
        problemas={[
          {
            quando: "“Os anexos estão desligados nesta conta”",
            fazer: "A própria tela avisa. O resto da ficha funciona normalmente. Fale com o suporte para ligar os anexos.",
          },
        ]}
      />

      <Subtitulo id="vender">Vender a máquina</Subtitulo>
      <Tarefa
        paraQueServe="Vender a máquina como qualquer item, pelo Vender ou por orçamento."
        passos={[
          <>Confira a ficha: a entrada precisa estar lançada e recebida, e a situação precisa ser <strong>Disponível</strong> (botão <strong>Marcar como disponível</strong>).</>,
          <>Confira o preço: quem define é o gestor da loja, em <strong>Editar</strong>. Sem preço, a máquina não vende.</>,
          <>Abra <Link className="underline" href={`${B}/vender`}>Vender</Link>, na loja da máquina, e busque pelo código <strong>MAQ</strong> ou pelo nome. A quantidade é sempre 1.</>,
          <>Ou faça um <Link className="underline" href={`${B}/orcamento`}>orçamento</Link>. Ele pode ser feito antes de a máquina estar pronta: as condições são conferidas na hora de faturar.</>,
        ]}
        problemas={[
          {
            quando: "“Lance a entrada da máquina antes de vender”",
            fazer: "A nota ainda não foi lançada, ou a compra não foi recebida. Lance a nota ou receba a compra.",
          },
          {
            quando: "“Marque a máquina como Disponível antes de vender”",
            fazer: "Abra a ficha e clique em Marcar como disponível.",
          },
          {
            quando: "O Vender diz que a máquina está “sem preço nesta loja” ou que ela “fica na loja ...”",
            fazer: "Confira a loja escolhida no Vender: a máquina só é vendida pela loja dela e não se transfere. Se a loja é a certa, falta o preço na ficha.",
          },
        ]}
      />

      <Subtitulo id="depois-da-venda">Depois da venda</Subtitulo>
      <p>
        A ficha mostra o <strong>Custo da máquina</strong>, o <strong>Vendida por</strong> e a <strong>Margem</strong>, com a
        palavra <strong>Sobra</strong> ou <strong>Prejuízo</strong>, e leva à venda. A margem é o preço vendido menos o custo
        da máquina: comissão e impostos não são descontados ali, eles entram no resultado da loja.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-texto marker:text-texto-discreto">
        <li>O custo fica fechado: não dá para lançar, ligar nem desfazer custo, nem editar os dados.</li>
        <li>Nota de oficina que chegar depois entra como despesa comum, no A pagar ou pelas Notas recebidas.</li>
        <li>Corrigir ou cancelar a compra da máquina vendida, ou uma conta que faz parte do custo dela, é recusado. Pagar a conta continua normal.</li>
        <li>Venda com máquina não tem devolução nem troca. Para tirar outro item, edite a venda. Para desfazer a venda da máquina, cancele a venda: a ficha reabre.</li>
        <li>Máquina usada também não entra como item novo de uma troca.</li>
      </ul>

      <Subtitulo id="onde-aparece">Onde a máquina aparece e onde não</Subtitulo>
      <ul className="list-disc space-y-1 pl-5 text-texto marker:text-texto-discreto">
        <li>
          <strong>Não aparece</strong> em Produtos, Estoque, Precisa repor, etiquetas, nem no quadro{" "}
          <Link className="underline" href={`${B}/estoque-a-custo`}>Estoque a custo</Link> (a aba Estoque das Estatísticas), que
          avisa quando há máquina vendida no período fora dele.
        </li>
        <li>
          <strong>Aparece</strong> no Vender, no orçamento, na aba <Link className="underline" href={`${B}/itens`}>Itens</Link>{" "}
          das Estatísticas e na <Link className="underline" href={`${B}/dre`}>DRE</Link>.
        </li>
        <li>Máquina não se transfere entre lojas.</li>
      </ul>

      <Subtitulo id="troca">Receber uma máquina como parte do pagamento</Subtitulo>
      <Tarefa
        paraQueServe="O cliente compra uma máquina sua e dá a dele como parte do pagamento. A dele entra como compra, a sua sai como venda, e o Encontro de contas abate uma da outra."
        passos={[
          <>Cadastre o cliente em <Link className="underline" href={`${B}/clientes`}>Clientes</Link> e também em <Link className="underline" href={`${B}/fornecedores`}>Fornecedores</Link>, com <strong>o mesmo CPF ou CNPJ</strong> nos dois.</>,
          <>Em <strong>Gestão de Máquinas</strong>, clique em <strong>Nova máquina</strong> para a máquina do cliente. Escolha <strong>Comprei agora</strong>, o cliente como fornecedor, o valor combinado na troca e, em <strong>Forma de pagamento</strong>, <strong>A prazo</strong>. Nenhum dinheiro sai: fica uma conta a pagar ao cliente.</>,
          <>Venda a sua máquina para o cliente, no <strong>Vender</strong> ou faturando um orçamento. No pagamento, lance o valor da troca em <strong>Fiado</strong> e o restante do jeito que ele for pagar. Não use Boleto para a parte da troca: o boleto não entra no Encontro de contas.</>,
          <>Abra <strong>Financeiro</strong> e <Link className="underline" href={`${B}/dinheiro#encontro-de-contas`}>Encontro de contas</Link>. Na linha do cliente, clique em <strong>Fazer o encontro</strong>. Quem faz é o Dono ou o Financeiro.</>,
          <>Marque a venda da sua máquina e a compra da máquina dele, confira o <strong>Valor do encontro</strong>, clique em <strong>Conferir e confirmar o encontro</strong> e em <strong>Confirmar</strong>.</>,
        ]}
        problemas={[
          {
            quando: "O cliente não aparece no Encontro de contas",
            fazer: "Confira se o CPF ou CNPJ é o mesmo no cliente e no fornecedor, e se há conta em aberto dos dois lados. Os dois lados precisam ser de lojas da mesma empresa.",
          },
          {
            quando: "O fiado é recusado",
            fazer: <>O fiado segue o limite e o bloqueio do cliente. Veja <Link className="underline" href={`${B}/fiado`}>Fiado e receber fiado</Link>.</>,
          },
          {
            quando: "As duas máquinas não têm o mesmo valor",
            fazer: "O encontro abate o menor valor. O que sobrar continua em aberto, para receber do cliente ou pagar a ele.",
          },
        ]}
      />

      <Subtitulo id="duvidas">Dúvidas comuns</Subtitulo>
      <ul className="list-disc space-y-2 pl-5 text-texto marker:text-texto-discreto">
        <li>
          <strong>Uma conta cobre duas máquinas.</strong> Lance como duas contas: cada conta vai inteira para uma máquina só.
        </li>
        <li>
          <strong>A máquina já está cadastrada como produto comum.</strong> Antes de criar a ficha, zere o produto: abra-o em{" "}
          <Link className="underline" href={`${B}/produtos`}>Produtos</Link>, clique em <strong>Contar estoque</strong> e
          informe zero.
        </li>
        <li>
          <strong>Cadastrei por engano.</strong> Primeiro desfaça os custos da reforma. Se a máquina entrou por{" "}
          <strong>Comprei agora</strong> ou por nota, peça ao gestor da loja para cancelar a compra em{" "}
          <Link className="underline" href={`${B}/compras`}>Compras</Link>. Só então o botão <strong>Arquivar</strong> aparece na ficha. Se a conta da compra já foi paga no A pagar,
          estorne esse pagamento antes. Se o dinheiro saiu na hora de lançar a compra (à vista ou entrada), ele volta
          junto com o cancelamento. Na máquina que <strong>Já era nossa</strong>, basta arquivar: a
          entrada informada é cancelada junto. Se só o custo ou a data dela está errado, não arquive: corrija em{" "}
          <strong>Editar</strong>.
        </li>
        <li>
          <strong>Não aparecem os botões de custo na ficha.</strong> A máquina foi vendida ou arquivada, ou você não tem a
          permissão <strong>Lançar compra</strong> nesta loja.
        </li>
      </ul>
    </div>
  );
}
