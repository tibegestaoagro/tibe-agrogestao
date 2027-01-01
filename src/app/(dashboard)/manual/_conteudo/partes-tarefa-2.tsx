import Link from "next/link";
import { Chamada } from "../_components/chamada";
import { Animacao } from "../_components/animacao";
import { Figura } from "../_components/figura";
import { Subtitulo, Tarefa } from "../_components/tarefa";
import { BASE_DO_EMPORIO } from "./indice";

const B = BASE_DO_EMPORIO;

export function ParteDeVender() {
  return (
    <div className="space-y-2">
    <Tarefa
      paraQueServe="Registrar a venda no balcão em poucos segundos, tirar do estoque e lançar o dinheiro no caixa aberto."
      passos={[
        <>Abra <strong>Vender</strong>. A tela já abre em <strong>Venda</strong>. Se você trabalha em mais de uma loja, confira a <strong>Loja</strong>.</>,
        "Busque o produto pelo nome, pela marca ou pelo código e toque nele. Repita para cada item.",
        <>Ajuste a quantidade. O preço do item aparece num campo, já com o preço da tabela da loja, e a linha mostra o total do item. Para cobrar mais caro, mude o preço no campo: ele só aceita subir (é o acréscimo), e a linha passa a dizer “Tabela R$ X, vendido por R$ Y”. Qualquer vendedor pode subir o preço, sem PIN. Para vender por menos, não baixe o preço: use o <strong>Desconto (%)</strong>. Produto sem preço na loja não vende.</>,
        <>Se precisar dar desconto, preencha <strong>Desconto (%)</strong> na linha do item (num mesmo item vale um ou outro: com o preço acima da tabela o Desconto (%) fica desligado, e com desconto o preço volta para a tabela), ou <strong>Desconto no total (R$, opcional)</strong> para a venda inteira. O desconto no total fica logo depois dos itens, sempre à vista. A tela mostra o total já com o desconto. Até o limite de desconto da loja você mesmo dá.</>,
        <>Se o desconto passar do limite da loja, a tela avisa e aparece <strong>Pedir autorização do gestor</strong>. Escolha o gestor, e ele digita o PIN dele. A autorização vale 15 minutos, naquela loja, até aquele percentual de desconto. Se você é o gestor da loja, não precisa de PIN.</>,
        <>Para dar um brinde, adicione o item cadastrado com preço R$ 0,00 (por exemplo, BONUS). Ele aparece como <strong>Brinde</strong>, sem preço, e acompanha a venda dos outros itens.</>,
        <>O campo <strong>Cliente</strong> já começa em <strong>Consumidor final</strong>, para quem não quer se identificar. Para vender a um cliente de verdade, clique em <strong>Trocar</strong> e busque pelo nome, pelo CPF ou CNPJ, ou por um pedaço do telefone. Para cadastrar na hora, clique em <strong>Não achou? Cadastrar novo</strong>, na janela: na pessoa física, nome e telefone; na jurídica, também o CNPJ e o endereço principal.</>,
        <>Se aparecer <strong>Cadastro incompleto</strong>: se quiser, clique em <strong>Completar cadastro</strong>; a venda passa assim mesmo.</>,
        <>Para corrigir o cadastro do cliente escolhido, clique em <strong>Editar</strong>, ao lado de <strong>Trocar</strong>: abre <strong>Editar cliente</strong>, e <strong>Salvar cliente</strong> volta para a venda como ela estava. O Consumidor final e o cliente arquivado não têm o botão.</>,
        <>Em <strong>Pagamento</strong>, toque em <strong>+ Dinheiro</strong>, <strong>+ PIX</strong>, no botão de uma forma de pagamento da loja (por exemplo <strong>+ Cielo</strong> ou <strong>+ Link Mercado Pago</strong>), <strong>+ Cheque</strong>, <strong>+ Boleto</strong> ou <strong>+ Fiado</strong> e digite o valor. Dá para dividir em mais de uma forma. A soma precisa fechar o total, e só o dinheiro dá troco. No cheque, basta o valor e o <strong>Em nome de</strong>, que já vem com o nome do cliente: mude se o cheque for de outra pessoa (cheque de terceiros). Se você está com o cheque na mão, clique em <strong>Tenho os dados do cheque</strong> e preencha o número, o banco, a agência, a conta, o <strong>CPF ou CNPJ do emitente</strong> e o bom para (a observação é opcional); se não, o Financeiro ou o Gestor da loja completam depois. O emitente é quem assinou o cheque: o sistema nunca copia o CPF do cadastro do cliente. Vários cheques na mesma venda são vários <strong>+ Cheque</strong>. No boleto, informe o <strong>Vencimento</strong> (hoje ou depois) e, se quiser, o número; o boleto é gerado no banco, o Tibé só o registra, e cada parcela é uma linha.</>,
        <>No cartão e no link de pagamento, o botão é o nome da forma que o Dono ou o Financeiro cadastrou em <Link className="underline" href={`${B}/configuracoes#formas-de-pagamento`}>Configurações</Link>, e a loja só vê as formas ligadas que valem para ela, em ordem alfabética. Não há mais bandeira nem adquirente para escolher. Na forma parcelada, o seletor de <strong>Número de parcelas</strong> mostra só <strong>1x</strong> e os números que têm taxa. A gerência (Dono, Gerente geral, Gestor da loja e Financeiro) vê a taxa e o valor líquido antes de fechar, e a venda guarda a taxa que valia na hora. A taxa fixa em reais, quando existe, aparece separada da porcentagem. Se a maquininha da forma conta o prazo em dias úteis, a data da parcela já vem ajustada para um dia útil (fim de semana e feriado nacional passam para o dia seguinte). Se ela antecipa sozinha as vendas no crédito, a gerência vê também a linha <strong>Antecipado: cai em</strong> a data e o <strong>líquido estimado</strong> depois do custo da antecipação. Se a loja ainda não tem forma ligada, nenhum botão de cartão aparece e a tela diz <strong>Cadastre as formas de pagamento em Configurações</strong>. Ao editar uma venda antiga no cartão, a linha vem sem forma: escolha a forma no campo <strong>Forma de pagamento</strong> da linha.</>,
        <>No <strong>+ PIX</strong>, o campo <strong>Conta do PIX</strong> já vem com a conta da loja. Para faturar em outra, abra a lista: só aparecem as contas liberadas para a loja. Embaixo, o <strong>favorecido</strong> e o <strong>CNPJ</strong> da conta escolhida aparecem para você conferir com o cliente. Se a loja não tem conta padrão e há várias contas, escolha uma.</>,
        <>Se a venda é de um franqueado, escolha o <strong>Franqueado (opcional)</strong> e digite o <strong>Crédito do franqueado (R$)</strong>. O crédito é cobrado a mais do cliente, como o frete: a soma do pagamento precisa fechar o total com o crédito. Ele fica fora do faturamento e entra no saldo do franqueado. O papel do cliente não mostra o crédito: ele vem repartido nos preços dos itens, e o papel soma o que o cliente paga. Uma venda é de franqueado ou de vendedor, nunca dos dois: escolher um tira o outro. Veja <Link className="underline" href={`${B}/franqueados`}>Franqueados</Link>.</>,
        <>Se a loja cobra a entrega do cliente, digite o valor em <strong>Frete cobrado do cliente (opcional)</strong>. O cliente paga os itens mais o frete, e a soma do pagamento precisa fechar o <strong>Total com frete</strong>. Em <strong>Origem da venda</strong>, escolha <strong>Balcão</strong> ou <strong>E-commerce</strong>.</>,
        <>Confira o <strong>Vendedor (opcional)</strong>. Se o seu usuário está ligado a um vendedor, ele já vem escolhido: se outro colega atendeu, escolha o nome dele, ou deixe <strong>Sem vendedor</strong>. O Caixa escolhe quem atendeu, numa fileira de botões com o número e o nome de cada vendedor (como <strong>1 Maria</strong>): toque no botão ou aperte o número no teclado (o 0 é Sem vendedor). A comissão só vai para quem está escolhido na venda: sem vendedor, não há comissão. Veja <Link className="underline" href={`${B}/vendedores`}>Vendedores</Link>.</>,
        <>Clique em <strong>Fechar a venda</strong>. A venda cai no caixa aberto da loja.</>,
        <>O quadro <strong>Venda registrada</strong> mostra o valor, a <strong>Venda nº</strong> e o troco. Se o cliente quiser o papel, clique em <strong>Imprimir A4</strong> ou <strong>Imprimir cupom</strong>.</>,
      ]}
      problemas={[
        {
          quando: "“Nenhum caixa aberto nesta loja. Abra o caixa com o troco inicial para vender.”",
          fazer: <>Toda venda precisa de um caixa aberto. Com o caixa fechado, a faixa no alto do balcão diz “Dá para montar a venda; para fechar, abra o caixa” e traz o botão <strong>Abrir o caixa</strong> (com mais de um caixa fechado, escolha antes em <strong>Escolha o caixa a abrir</strong>). Conte o troco e abra ali mesmo. Se foi o Fechar a venda que parou, a venda fecha sozinha assim que o caixa abre, com os mesmos itens.</>,
        },
        {
          quando: "“Há mais de um caixa aberto. Escolha o caixa.”",
          fazer: <>Escolha no campo <strong>Caixa</strong> em qual gaveta o dinheiro entra.</>,
        },
        {
          quando: "“Escolha o cliente da venda.”",
          fazer: "Toda venda tem cliente. Se a pessoa não quer se identificar, deixe o Consumidor final; para outro, clique em Trocar.",
        },
        {
          quando: "“Fiado precisa do cliente de verdade, não do Consumidor final.” (ou o mesmo para o cheque e o boleto)",
          fazer: "A janela de clientes abre sozinha. Escolha o cliente de verdade, ou cadastre pelo botão Não achou? Cadastrar novo.",
        },
        {
          quando: "“Escolha o vendedor ou o franqueado, não os dois.”",
          fazer: "Uma venda não leva vendedor e franqueado juntos. Deixe o campo Vendedor em Sem vendedor, ou tire o franqueado.",
        },
        {
          quando: "A venda de saca fechada é recusada",
          fazer: "Não há saca lacrada no estoque. Vender saca fechada exige saca fechada de verdade. Faça uma contagem, lance a compra, ou venda a granel.",
        },
        {
          quando: "O PIX é recusado, ou pede “Escolha a conta do PIX”",
          fazer: "A loja não tem conta de PIX padrão e há mais de uma conta liberada: escolha a conta no campo Conta do PIX. Se nenhuma conta aparece, ou a conta escolhida não está liberada para a loja, chame o Dono ou o Gestor para cadastrar ou liberar a conta em Caixa.",
        },
        {
          quando: "O cartão é recusado",
          fazer: <>A frase diz o motivo: a forma está desligada, arquivada, não vale nesta loja, não aceita parcelado ou não tem taxa para aquele número de parcelas. O Dono ou o Financeiro acerta em <Link className="underline" href={`${B}/configuracoes#formas-de-pagamento`}>Configurações</Link>, em Formas de pagamento.</>,
        },
        {
          quando: "“O desconto de X% passa do limite de Y% desta loja. O gestor da loja precisa autorizar com o PIN dele.”",
          fazer: <>O desconto passou do limite da loja. Clique em <strong>Pedir autorização do gestor</strong>, escolha o gestor e peça que ele digite o PIN. Ou reduza o desconto até o limite. Se a loja quer autorização em todo desconto, o Dono configura o limite em 0%.</>,
        },
        {
          quando: "“PIN incorreto.”",
          fazer: "O gestor digitou um PIN que não é o dele. Confira com ele e tente de novo. Se ele esqueceu, o Dono ou o Gerente geral apagam o PIN na Equipe, e ele cadastra outro em Minha senha.",
        },
        {
          quando: "“Muitas tentativas. Tente de novo em 15 minutos.”",
          fazer: "Foram cinco PINs errados seguidos. As tentativas desse gestor ficam travadas por 15 minutos. Peça a autorização a outro gestor da loja, ou espere.",
        },
        {
          quando: "“Cadastre o preço de ... nesta loja antes de vender.”",
          fazer: "O produto não tem preço nesta loja, então não há campo de preço para mexer. Chame o Gestor ou o Dono para cadastrar em Preço por loja, no produto.",
        },
        {
          quando: "A venda só com brinde é recusada: um brinde acompanha uma venda",
          fazer: "Brinde é o item de preço R$ 0,00 que sai junto com outra compra. Junte ao menos um item com preço. Para dar um item com preço de graça, use desconto de 100%, que pede o PIN do gestor.",
        },
      ]}
    >
      <Figura id="balcao-venda" />
      <Figura id="balcao-campos-a-vista" />
      <Figura id="balcao-cliente-vendedor" />
      <Figura id="balcao-escolher-cliente" />
      <Figura id="balcao-pagamento" />
      <Animacao id="balcao-conta-pix" />
      <Animacao id="balcao-credito-franqueado" />
      <Figura id="venda-impressa" />
      <Chamada tipo="atencao">
        <p>
          O papel diz “sem valor fiscal”: ele não é nota fiscal. Para imprimir de novo depois, abra a venda em Vendas (o Caixa vê só as de hoje). Como
          ajustar o papel está em <Link className="underline" href={`${B}/configuracoes`}>Configurações e impressão</Link>.
          Para salvar um preço para o cliente decidir depois, veja{" "}
          <Link className="underline" href={`${B}/orcamento`}>Orçamento</Link>.
        </p>
      </Chamada>
      <Chamada tipo="saiba">
        <p>
          Se a venda saiu com <strong>custo provisório</strong>, o sistema vendeu sem ter a compra lançada. Quando a
          compra entrar, a venda antiga não muda. O resultado dela fica marcado como estimado.
        </p>
      </Chamada>
    </Tarefa>

      <Subtitulo>Leitor de código de barras e atalhos do teclado</Subtitulo>
      <Tarefa
        paraQueServe="Vender mais rápido no computador: ler a embalagem em vez de buscar, e usar o teclado em vez do mouse."
        passos={[
          <>Com o cursor na busca de produto, leia a embalagem com o leitor. O produto entra na venda já na apresentação lida, e a busca fica pronta para a próxima leitura.</>,
          "Leu o mesmo produto de novo? A quantidade da linha sobe 1. Três leituras da saca viram quantidade 3.",
          "Sem leitor, digitar o código na busca e apertar Enter faz o mesmo.",
          <>No computador, a tecla de cada atalho aparece ao lado do campo dela: <strong>F2</strong> vai para a busca de produto, <strong>F4</strong> abre a troca do cliente, <strong>F8</strong> vai para o Vendedor, <strong>F9</strong> vai para as formas de pagamento e <strong>Ctrl+Enter</strong> fecha a venda (ou salva o orçamento).</>,
        ]}
        problemas={[
          {
            quando: "“Nenhum produto com o código ...”",
            fazer: <>Nenhuma apresentação tem esse código. Cadastre o código no produto, como em <Link className="underline" href={`${B}/produtos`}>Cadastrar produto</Link>.</>,
          },
          {
            quando: "O atalho não faz nada",
            fazer: "Feche a janela ou o painel que estiver aberto: com ele por cima, os atalhos não agem. As teclas podem ter sido trocadas: confira a que aparece ao lado do campo.",
          },
        ]}
      >
        <Chamada tipo="saiba">
          <p>
            O Ctrl+Enter passa pelas mesmas conferências do botão Fechar a venda: se faltar pagamento ou cliente, a venda
            não fecha e o aviso aparece no campo. O Enter do leitor nunca fecha a venda. Os atalhos e as teclas ao lado dos campos
            só aparecem no computador. As teclas são escolhidas em{" "}
            <Link className="underline" href={`${B}/configuracoes`}>Configurações</Link>.
          </p>
        </Chamada>
        <p className="text-texto">
          Máquina usada se vende como qualquer item, pelo código MAQ, com condições próprias: veja{" "}
          <Link className="underline" href={`${B}/maquinas-usadas#vender`}>Gestão de Máquinas</Link>.
        </p>
      </Tarefa>
    </div>
  );
}

export function ParteDeDevolver() {
  return (
    <div className="space-y-2">
      <Tarefa
        paraQueServe="Desfazer uma venda, ou parte dela, sem apagar nada: tudo fica gravado."
        passos={[
          <>Abra <strong>Vendas</strong> e clique na venda.</>,
          <><strong>Devolver</strong>: escolha os itens e as quantidades. A mercadoria volta para o estoque (ou vira perda, se estiver estragada). Em <strong>Como devolver o valor</strong>, escolha <strong>Devolver em dinheiro (sai da gaveta)</strong> ou <strong>Abater do fiado do cliente</strong>. O valor devolvido é o que o item pagou de fato: se a venda teve desconto, inclusive o desconto no total, a devolução leva a parte proporcional.</>,
          <><strong>Trocar</strong>: devolve os itens e já abre uma venda nova, ligada à primeira. A venda nova segue o mesmo desconto e o mesmo pedido de autorização do balcão: desconto acima do limite da loja pede o PIN do gestor.</>,
          <><strong>Editar</strong>: para corrigir itens, frete ou pagamento de uma venda concluída. Ele cancela a venda e registra outra no lugar, com outro número, e as duas ficam ligadas (<strong>Substituída pela venda nº</strong> e <strong>Substitui a venda nº</strong>). As linhas que já estavam na venda original mantêm o preço dela, mesmo que o cadastro tenha mudado; só item novo sai pelo preço de hoje. Se a venda foi no crédito parcelado, o balcão mostra <strong>Venda original: crédito em 3x.</strong> (ou o número que foi) acima do pagamento, e o Tibé recusa a troca para uma forma que não parcele no mesmo número de vezes: escolha uma que parcele, ou ligue o parcelado da forma em <strong>Configurações</strong>. É do Gestor e do Dono, e não vale para venda com devolução.</>,
          <><strong>Cancelar venda</strong>: desfaz a venda inteira, com o <strong>Motivo</strong>. O estoque volta e o dinheiro sai de onde entrou. É do Gestor e do Dono.</>,
          <>Quando o dinheiro sai do caixa, a loja precisa de um caixa aberto. Com mais de um aberto, escolha em <strong>Caixa de onde sai o dinheiro</strong>.</>,
        ]}
        problemas={[
          {
            quando: "Os botões Devolver e Trocar não aparecem para o Vendedor",
            fazer: "É uma permissão extra, desligada por padrão. Peça ao Dono para ligar.",
          },
          {
            quando: "O Caixa não vê Devolver, Trocar nem Cancelar venda",
            fazer: "É assim mesmo: o Caixa não devolve, não troca e não cancela. Chame o Gestor.",
          },
          {
            quando: "“Nenhum caixa aberto nesta loja.”",
            fazer: "A devolução ou o cancelamento em dinheiro sai de um caixa aberto. Abra o caixa em Caixa e tente de novo.",
          },
          {
            quando: "O cancelamento é recusado",
            fazer: "Se a venda teve cheque que já foi depositado, compensado ou repassado a um fornecedor, não dá para cancelar. Resolva o cheque primeiro, ou faça uma devolução.",
          },
          {
            quando: "O cliente quer crédito na loja",
            fazer: "Ainda não existe crédito na loja. Devolva o dinheiro ou abata o fiado dele.",
          },
        ]}
      >
        <Figura id="venda-detalhe" />
        <p className="text-texto">
          Venda com máquina usada não tem devolução nem troca: veja{" "}
          <Link className="underline" href={`${B}/maquinas-usadas#depois-da-venda`}>Gestão de Máquinas</Link>.
        </p>
      </Tarefa>
      <Chamada tipo="saiba">
        <p>
          Cartão: as parcelas que ainda não caíram são canceladas. A que já caiu vira uma saída da conta. A parcela já conferida é estornada pelo valor que caiu e aparece como Estorno de cartão no extrato; a conferência fica na história. Cheque
          recebido volta para o cliente.
        </p>
        <p>
          Se a venda veio de um orçamento, cancelar a venda devolve o orçamento a aberto, e ele pode ser faturado de novo.
        </p>
      </Chamada>
    </div>
  );
}

export function ParteDeFiado() {
  return (
    <div className="space-y-2">
      <Tarefa
        paraQueServe="Vender para o cliente pagar depois, sem perder a conta de quem deve."
        passos={[
          <>No balcão, o cliente começa como Consumidor final, e ele não compra fiado. Clique em <strong>Trocar</strong> e busque o cliente de verdade.</>,
          <>Se o cliente ainda não está cadastrado, clique em <strong>Não achou? Cadastrar novo</strong>, na janela, e cadastre na hora: na pessoa física, nome e telefone; na jurídica, também o CNPJ e o endereço principal.</>,
          <>Em <strong>Pagamento</strong>, toque em <strong>+ Fiado</strong> e digite o valor que ele não paga agora.</>,
          <>Se combinaram uma data, preencha <strong>Vence em (opcional)</strong>. Não há juros nem multa.</>,
          <>Clique em <strong>Fechar a venda</strong>. Como toda venda, ela precisa de um caixa aberto. O sistema guarda o valor do fiado como dívida do cliente.</>,
        ]}
        problemas={[
          {
            quando: "“Fiado precisa do cliente de verdade, não do Consumidor final.”",
            fazer: "Clique em Trocar, escolha o cliente que vai pagar depois, ou cadastre em Não achou? Cadastrar novo.",
          },
        ]}
      >
        <Figura id="fiado-lista" />
      </Tarefa>

      <Subtitulo>Receber fiado</Subtitulo>
      <Tarefa
        paraQueServe="Registrar o pagamento de quem devia, mesmo que seja só uma parte."
        passos={[
          <>Abra <strong>Vendas</strong> e <strong>Fiado</strong> e ache o cliente: digite o nome, o CPF ou o telefone em <strong>Buscar cliente</strong>. Quem tem mais de uma loja pode limitar a lista pelo botão <strong>Loja</strong>, no alto da tela.</>,
          <>Clique em <strong>Receber</strong>.</>,
          <>Digite o <strong>Valor recebido (R$)</strong>. Pode ser menos do que o cliente deve.</>,
          <>Em <strong>Como o cliente pagou</strong>, escolha Dinheiro (entra na gaveta) ou PIX (entra na conta marcada em <strong>Conta do PIX</strong>, que vem com a conta PIX da loja: troque se o cliente pagou em outra conta liberada). Confira a <strong>Loja que recebe</strong>.</>,
          <>Em dinheiro, o valor entra num caixa aberto da loja. Com mais de um aberto, escolha em <strong>Caixa que recebe</strong>.</>,
          <>No PIX, o Financeiro, o Gerente geral e o Dono veem o campo <strong>Data em que caiu</strong>: ele vem com hoje, e dá para pôr o dia em que o dinheiro caiu de verdade, até 31 dias para trás ou para frente, para o extrato bater com o do banco. Dinheiro na gaveta é sempre de hoje.</>,
          <>Clique em <strong>Registrar recebimento</strong>. O pagamento abate primeiro a dívida mais antiga.</>,
          <>Para dar um desconto ou cobrar juros e multa, clique em <strong>Dar desconto ou cobrar juros e multa</strong>. Desconto e encargos são de <strong>uma conta</strong>: escolha qual em <strong>Conta que recebe o desconto ou os encargos</strong>, e digite o <strong>Desconto (R$)</strong>, os <strong>Juros (R$)</strong>, a <strong>Multa (R$)</strong> ou <strong>Outros acréscimos (R$)</strong>. Com isso, o <strong>Valor recebido</strong> passa a ser o <strong>dinheiro</strong> que entra, e ele já vem com o que quita a conta: o que falta, mais os encargos, menos o desconto. A linha <strong>Dinheiro: R$ X</strong> mostra o que entra e quanto abate da conta.</>,
          <>O desconto nunca passa do que falta da conta. Se ele quita a conta sem entrar dinheiro nenhum, o <strong>Motivo do desconto</strong> é obrigatório. O desconto entra no Resultado da loja como <strong>Descontos dados</strong>, e os encargos como <strong>Juros e multas recebidos</strong>.</>,
          <>Se o cliente pagou parte em dinheiro e parte em PIX, digite a primeira parte em <strong>Valor recebido</strong> e clique em <strong>Acrescentar outro meio</strong> para a outra. Cada linha tem o seu meio, o seu valor e, no PIX, a sua conta. A linha <strong>Dinheiro</strong> soma as linhas, e o sistema confere o total antes de gravar.</>,
          <>O cliente pode pagar o fiado com <strong>Cheque</strong>, como forma principal ou em <strong>Acrescentar outro meio</strong>. Preencha o número, o banco, a agência, a conta, o emitente, o <strong>CPF ou CNPJ do emitente</strong> e o bom para. Nada é obrigatório na hora, mas o cheque que entrar sem algum dado fica como <strong>A completar</strong> na carteira. O cheque quita a dívida na hora, mas <strong>não entra na gaveta nem na conta</strong>: o painel mostra <strong>Dinheiro</strong> e <strong>Cheque</strong> em linhas separadas, e o dinheiro só chega ao banco quando o cheque compensar. Se o cheque voltar, a dívida reabre sozinha.</>,
          <>Para desfazer um recebimento com cheque e dinheiro lançado de uma vez, use <strong>Estornar liquidação</strong> na ficha do cliente. O cheque que ainda está na carteira volta ao cliente. Cheque que já foi depositado, repassado ou compensado recusa o estorno da liquidação: resolva o cheque na carteira (<strong>Voltou de vez</strong> ou <strong>Repassado voltou</strong>).</>,
        ]}
        problemas={[
          {
            quando: "“Valor recebido” maior ou menor do que eu esperava depois de pôr o desconto",
            fazer: "É o dinheiro que entra, e não o quanto da dívida some. Veja a linha Dinheiro, embaixo: ela diz o que entra e quanto abate da conta.",
          },
          {
            quando: "O painel diz que o desconto passa do que falta",
            fazer: "O desconto é de uma conta, e não pode ser maior do que o que ainda falta nela. Escolha a conta certa ou diminua o desconto.",
          },
          {
            quando: "O painel diz “Nenhum caixa aberto nesta loja.”",
            fazer: <>Receber em dinheiro precisa de um caixa aberto. Clique em <strong>Abrir o caixa</strong>, abra com o troco e volte ao Fiado. Em PIX, o caixa não é preciso.</>,
          },
          {
            quando: "O cliente pagou com cheque e o cheque voltou",
            fazer: "A dívida volta para o fiado dele sozinha. Você não precisa lançar nada.",
          },
        ]}
      >
        <Figura id="fiado-receber" />
        <Figura id="fiado-desconto" />
      </Tarefa>

      <Subtitulo id="receber-em-lote">Receber de vários clientes de uma vez</Subtitulo>
      <Tarefa
        paraQueServe="Fechar num só movimento o que vários clientes pagaram juntos, por exemplo no fim do dia."
        passos={[
          <>Em <strong>Fiado</strong>, ou em <strong>A receber</strong>, aba Fiado, depois de clicar em <strong>Por cliente</strong>, marque a caixinha de cada cliente, ou <strong>Marcar todos</strong>.</>,
          <>Clique em <strong>Receber dos marcados</strong>. Em <strong>Valor a receber por cliente</strong>, cada um já vem com tudo o que deve. Para receber só uma parte de alguém, digite o valor menor.</>,
          <>Escolha <strong>Como pagaram</strong> (dinheiro ou PIX) e a <strong>Loja que recebe</strong>. O meio vale para o lote inteiro, e o botão mostra o total.</>,
          <>Clique no botão com o total. É <strong>uma liquidação só</strong>: se uma linha for recusada, nenhuma é gravada. Para desfazer, abra a ficha de um dos clientes e use <strong>Estornar liquidação</strong>: todas as baixas voltam juntas.</>,
        ]}
        problemas={[
          {
            quando: "O lote foi recusado e nenhum cliente recebeu",
            fazer: "É de propósito: o lote é uma operação só. Leia a recusa, corrija a linha indicada (o valor de um cliente que passa do que ele deve, por exemplo) e envie de novo.",
          },
        ]}
      >
        <Figura id="receber-lote" />
      </Tarefa>

      <Subtitulo id="estornar-recebimento">Estornar um recebimento de fiado</Subtitulo>
      <Tarefa
        paraQueServe="Desfazer um recebimento lançado por engano, ou só uma parte dele, sem apagar nada: a dívida volta para o cliente e o histórico fica inteiro."
        passos={[
          <>Abra a ficha do cliente (em <strong>Fiado</strong> ou <strong>Clientes</strong>, clicando no nome; ou na aba <strong>Recebidas</strong>, no A receber, clicando no nome do cliente) e desça até <strong>Recebimentos</strong>. Só o Dono, o Gerente geral e o Financeiro veem o botão <strong>Estornar</strong>, na linha de cada recebimento.</>,
          <>No painel, <strong>Valor a estornar</strong> já vem com o que ainda pode voltar daquele recebimento. Para estornar só uma parte, digite um valor menor.</>,
          <>Escreva o <strong>Motivo</strong>: ele é obrigatório. Quem pode escolher a data do recebimento também escolhe a <strong>Data do estorno</strong>; os outros estornam hoje.</>,
          <>Clique em <strong>Estornar</strong>. O dinheiro sai de onde tinha entrado (a gaveta ou a conta do PIX), e a dívida do cliente volta no valor estornado. O recebimento original continua na lista, e ao lado dele entra uma linha <strong>Estorno de recebimento</strong>, com o motivo.</>,
          <>Se o cliente pagou várias dívidas de uma vez, a ficha mostra também <strong>Estornar liquidação</strong>, que estorna todos esses recebimentos de uma vez.</>,
        ]}
        problemas={[
          {
            quando: "O botão Estornar não aparece na ficha",
            fazer: "Quem estorna é o Dono, o Gerente geral e o Financeiro. O Vendedor, o Caixa e o Gestor da loja veem o recebimento, mas não o botão.",
          },
          {
            quando: "“O valor passa do que ainda pode voltar”",
            fazer: "Um recebimento não se estorna por mais do que valeu, somando os estornos anteriores. Digite o valor que o painel traz, ou menos.",
          },
          {
            quando: "O estorno de um recebimento em dinheiro é recusado porque a gaveta não tem o dinheiro",
            fazer: "A gaveta da loja não aceita ficar negativa, e o estorno precisa de um caixa aberto na loja. Confira o dinheiro que está nela e abra o caixa. O estorno de um recebimento em PIX, que sai da conta bancária, avisa o saldo e deixa confirmar mesmo assim.",
          },
        ]}
      >
        <Figura id="estornar-baixa" />
      </Tarefa>

      <Subtitulo>Limite, bloqueio e liberação</Subtitulo>
      <Tarefa
        paraQueServe="Não deixar o fiado crescer sem controle: cada cliente tem um limite e um prazo, e quem atrasa demais para de comprar fiado."
        passos={[
          <>O Financeiro (ou o Dono) define o prazo, o bloqueio e o limite padrão em <strong>Configurações</strong>, na seção <strong>Fiado</strong>. Para um cliente específico, abra a ficha dele e use <strong>Limite e prazo</strong>.</>,
          <>No balcão, ao escolher o cliente e tocar em <strong>+ Fiado</strong>, uma linha avisa quanto ele já deve e se está no limite ou bloqueado. Sem data em <strong>Vence em (opcional)</strong>, a venda vence no prazo do cliente.</>,
          <>A venda fiado é recusada quando o cliente tem fiado vencido há mais dias que o bloqueio da conta, ou quando o valor passa do limite. A recusa aparece no campo <strong>Pagamento</strong>, com o link para a ficha. Se couber menos, a mensagem diz quanto: troque a forma de pagamento para o resto.</>,
          <>Para vender mesmo assim, o Gestor da loja abre a ficha do cliente, clica em <strong>Liberar fiado hoje</strong>, escolhe a loja e escreve o motivo. A liberação vale para uma venda, até o fim do dia, e fica no Histórico.</>,
        ]}
        problemas={[
          {
            quando: "O Caixa não consegue liberar o cliente bloqueado",
            fazer: "É de propósito. Só o Gestor da loja libera, e o Caixa não digita a senha do gestor. Chame o Gestor, que libera pela ficha do cliente.",
          },
          {
            quando: "A liberação sumiu e a venda foi recusada de novo",
            fazer: "Cada liberação vale para uma venda só. Se a primeira venda fechou, peça outra liberação ao Gestor.",
          },
        ]}
      >
        <Figura id="fiado-credito" />
      </Tarefa>

      <Subtitulo>Cobrar fiado vencido</Subtitulo>
      <Tarefa
        paraQueServe="Lembrar quem está atrasado, do mais atrasado ao menos, sem caçar o cliente em lista nenhuma."
        passos={[
          <>Abra <strong>Meu Empório</strong>, depois <strong>Financeiro</strong>, <strong>A receber</strong> e a aba <strong>Vencidos</strong>. Cada cliente com fiado vencido aparece com o valor, há quantos dias e em quais lojas.</>,
          <>Para filtrar, use <strong>Filtrar por tempo de atraso</strong> e, se tiver mais de uma loja, o botão <strong>Loja</strong> do alto da tela.</>,
          <>Clique em <strong>Cobrar no WhatsApp</strong>, confira a mensagem (ela já vem com o nome e o valor, e dá para editar) e clique em <strong>Abrir o WhatsApp</strong>.</>,
          <>O WhatsApp do aparelho abre com o texto da conta, e a cobrança fica registrada: a linha passa a mostrar <strong>Cobrado em</strong> com a data, e a ficha do cliente também.</>,
        ]}
        problemas={[
          {
            quando: "O cliente aparece com “Sem telefone no cadastro”",
            fazer: <>Clique em <strong>Completar em Clientes</strong>, cadastre o telefone e volte a <Link className="underline" href={`${B}/dinheiro#a-receber`}>A receber › Vencidos</Link>.</>,
          },
        ]}
      >
        <p>
          A figura da tela Vencidos está em <Link className="underline" href={`${B}/dinheiro#a-receber`}>Financeiro</Link>.
        </p>
      </Tarefa>

      <Subtitulo>Fazer acordo de fiado</Subtitulo>
      <Tarefa
        paraQueServe="Juntar o fiado vencido de um cliente em parcelas que ele consegue pagar, sem juros."
        passos={[
          <>Abra <strong>Meu Empório</strong>, <strong>Vendas</strong> e <strong>Clientes</strong>, e a ficha do cliente. Na seção <strong>Acordos</strong>, clique em <strong>Fazer acordo</strong>.</>,
          <>Em <strong>Fiados do acordo</strong>, marque os fiados que entram. O <strong>Total do acordo</strong> aparece embaixo.</>,
          <>Escolha quantas <strong>Parcelas</strong>, a data da <strong>Primeira parcela em</strong> e o intervalo em <strong>A cada (dias)</strong>. Clique em <strong>Montar parcelas</strong>.</>,
          <>Se precisar, mude a data e o valor de cada parcela. A soma tem de fechar com o total.</>,
          <>Clique em <strong>Fechar o acordo</strong>. Os fiados escolhidos saem de Vencidos, e as parcelas passam a valer como fiado: vencem, bloqueiam e se recebem em <strong>A receber</strong> como qualquer outro.</>,
        ]}
        problemas={[
          {
            quando: "O botão Fazer acordo não aparece",
            fazer: "Só o Dono e o Financeiro fazem acordo. O Gerente geral e o Gestor veem o acordo na ficha, mas não o fazem. Também não aparece se o cliente não tem fiado em aberto.",
          },
          {
            quando: "“As parcelas somam R$ ... e o acordo é de R$ ...”",
            fazer: "Ajuste os valores até a soma bater com o total, ou clique em Montar parcelas de novo para dividir por igual.",
          },
          {
            quando: "O cliente continua bloqueado depois do acordo",
            fazer: "Uma parcela do acordo que venceu e não foi paga bloqueia o fiado como qualquer fiado atrasado. Receba a parcela ou peça ao Gestor a liberação do dia.",
          },
          {
            quando: "O acordo foi feito errado",
            fazer: "Na ficha do cliente, em Acordos, clique em Desfazer acordo e diga o motivo. As parcelas são canceladas e os fiados voltam para Vencidos, com o mesmo vencimento. O acordo fica listado como Desfeito, com a data e o motivo, e continua mostrando as Parcelas e as Dívidas de origem, cada linha marcada Desfeita. Só o Dono e o Financeiro desfazem.",
          },
          {
            quando: "“As dívidas de origem deste acordo não foram guardadas.”",
            fazer: "Acontece em acordo desfeito há mais tempo. As parcelas aparecem do mesmo jeito. Os fiados que voltaram estão na ficha do cliente, com o vencimento de antes.",
          },
          {
            quando: "O botão Desfazer acordo não aparece",
            fazer: "O acordo já tem movimento: uma parcela foi paga (mesmo em parte), foi abatida por devolução ou há parcela extra de cheque devolvido. Desfazer mentiria sobre o dinheiro que já entrou. Nesse caso, fale com o Dono.",
          },
        ]}
      >
        <Figura id="fiado-acordo" />
      </Tarefa>
    </div>
  );
}

export function ParteDeCaixa() {
  return (
    <div className="space-y-2">
      <p>
        Cada caixa da loja (Caixa 1, Caixa 2) é uma gaveta de dinheiro. O dia dele é um turno: abrir contando o troco,
        vender, fazer sangria quando junta dinheiro demais e encerrar separando o malote para o gerente. Toda venda, todo
        fiado recebido em dinheiro, toda devolução em dinheiro e toda despesa paga da gaveta caem num turno aberto.
      </p>
      <Figura id="caixa-gaveta" />
      <p>
        A tela do Caixa tem cinco abas, numa barra no alto da tela: <strong>Gavetas</strong> (os caixas
        de cada loja e, quando houver, o dinheiro que aguarda o gerente), <strong>Contas</strong> (o saldo de cada lugar, as
        disponibilidades, as contas bancárias e os limites), <strong>A receber</strong> (cartão, cheques e boletos),{" "}
        <strong>Transferências</strong> (passar dinheiro de um lugar para outro) e <strong>Movimentos</strong> (tudo que
        entrou e saiu). Quem cuida do dinheiro abre em Contas. Quem trabalha na loja abre em Gavetas. Cada pessoa vê só as
        abas que o seu papel permite. Quando há dinheiro aguardando confirmação, a aba Gavetas mostra o número.
      </p>

      <Subtitulo id="a-loja-do-caixa">A loja do Caixa</Subtitulo>
      <Tarefa
        paraQueServe="Ver o Caixa de uma loja de cada vez."
        passos={[
          <>O Caixa abre numa loja: quem enxerga uma loja só abre nela; quem enxerga várias abre na <strong>Loja principal</strong>, marcada em <Link className="underline" href={`${B}/configuracoes#loja-principal`}>Configurações</Link>. Sem loja principal, abre em <strong>Todas as lojas</strong>.</>,
          <>Para mudar, use o seletor <strong>Filtrar por loja</strong>, no alto da tela, ou escolha <strong>Todas as lojas</strong>. O botão <strong>Loja</strong> do topo do Empório não vale no Caixa.</>,
          <>A loja escolhida vale para a tela inteira: saldos, caixas, contas, cartão, cheques, boletos, transferências, entregas e movimentos. Das contas aparecem só as que valem para ela (o campo <strong>Lojas desta conta</strong>, no cadastro da conta). O formulário <strong>Transferir dinheiro</strong> continua com todas, para levar de uma loja a outra.</>,
          <>Se houver dinheiro aguardando confirmação em outra loja, a aba <strong>Gavetas</strong> mostra a quantidade e o link <strong>Ver todas as lojas</strong>.</>,
        ]}
      />

      <Subtitulo>Saldo de cada lugar</Subtitulo>
      <Tarefa
        paraQueServe="Ver quanto dinheiro tem cada gaveta, a gerência de cada loja e cada conta bancária, e abrir o extrato. É de quem cuida do dinheiro: o Financeiro, o Gerente geral e o Dono."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Caixa</strong>, na aba <strong>Contas</strong>. A seção <strong>Saldo de cada lugar</strong> é a primeira dela. Quem não cuida do dinheiro não vê a aba.</>,
          <>A seção mostra a loja escolhida em <strong>Filtrar por loja</strong>, no alto da tela (veja <strong>A loja do Caixa</strong>, acima).</>,
          <>Ao lado de <strong>Saldo</strong>, a coluna <strong>Com agendados</strong> soma ao saldo de hoje o que já está lançado com data futura (um pagamento agendado, por exemplo) e as parcelas do cartão que ainda vão cair. É o saldo futuro da conta. Quando difere do saldo, o número vem em negrito. Gaveta e gerência mostram um traço: a coluna é só das contas bancárias.</>,
          <>Na linha do lugar, clique em <strong>Ver extrato</strong>. O extrato abre em página própria, com <strong>Voltar ao Caixa</strong>, e cada linha mostra a descrição e o fornecedor ou o cliente. Ele mostra as entradas e saídas do período, com o saldo de abertura e o de fechamento. Na conta bancária, a linha com <strong>Com agendados</strong> aparece sempre, e o <strong>Saldo hoje</strong> junto dela só quando o período chega até hoje. A coluna <strong>Saldo</strong> mostra o saldo depois de cada linha. As baixas com data futura e as parcelas do <strong>Cartão</strong> de cada dia aparecem no fim do extrato, depois de <strong>Daqui para frente</strong>, com o saldo projetado linha a linha.</>,
          <>Na linha de uma conta bancária, o extrato traz <strong>Conferir com o banco</strong>. Veja em <Link className="underline" href={`${B}/dinheiro#conferir-com-o-banco`}>Financeiro</Link>.</>,
        ]}
      />

      <Subtitulo>Abrir o caixa</Subtitulo>
      <Tarefa
        paraQueServe="Começar o turno conferindo o troco que ficou na gaveta."
        passos={[
          <>Abra <strong>Caixa</strong>, na aba <strong>Gavetas</strong>. Em <strong>Caixas de cada loja</strong>, ache o caixa fechado e clique em <strong>Abrir</strong>.</>,
          <>Se falta troco, peça o reforço ao gerente e digite em <strong>Reforço da gerência (R$)</strong>. Ponha o reforço na gaveta. É opcional.</>,
          <>Conte tudo e digite em <strong>Troco contado (R$)</strong>: o troco do turno anterior mais o reforço, se houver. A tela mostra quanto o sistema espera.</>,
          <>Se o contado não bate com o esperado, escreva o motivo em <strong>Motivo da diferença</strong>.</>,
          <>Clique em <strong>Abrir o caixa</strong>.</>,
        ]}
        problemas={[
          {
            quando: "“Não há dinheiro suficiente para isso.”",
            fazer: "O reforço passou do que está Com a gerência. Diminua o reforço ou fale com o gerente.",
          },
          {
            quando: "“Este caixa já está aberto.”",
            fazer: "Outra pessoa abriu este caixa antes de você. Recarregue a tela e use o turno dela, ou abra outro caixa.",
          },
        ]}
      >
        <Figura id="caixa-abrir" />
        <Chamada tipo="dica">
          <p>
            Com o caixa fechado, a faixa no alto do balcão traz o botão <strong>Abrir o caixa</strong> (ou pede para escolher o
            caixa em <strong>Escolha o caixa a abrir</strong>). Abra ali mesmo, sem sair da venda.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Conferir no meio do turno</Subtitulo>
      <Tarefa
        paraQueServe="Contar o dinheiro sem encerrar o turno e ver se bate com o que o sistema calculou."
        passos={[
          <>Na linha do caixa aberto, clique em <strong>Conferir</strong>.</>,
          <>Conte o dinheiro e digite em <strong>Valor contado (R$)</strong>. A tela mostra quanto o sistema espera.</>,
          <>Se os dois forem diferentes, escreva o <strong>Motivo da diferença</strong>. Ele é obrigatório.</>,
          <>Clique em <strong>Registrar conferência</strong>. O turno continua aberto.</>,
        ]}
        problemas={[
          {
            quando: "O caixa tem menos que o esperado",
            fazer: "Registre a diferença com o motivo. A falta entra como despesa Diferença de caixa. Se a sobra aparece, entra como receita.",
          },
        ]}
      >
        <Figura id="caixa-conferir" />
      </Tarefa>

      <Subtitulo>Sangria</Subtitulo>
      <Tarefa
        paraQueServe="Tirar dinheiro do caixa no meio do turno e levar à gerência, ao banco ou a outra gaveta."
        passos={[
          <>Na linha do caixa aberto, clique em <strong>Sangria</strong>.</>,
          <>Digite o <strong>Valor retirado (R$)</strong>. Se quiser, escreva uma <strong>Observação</strong>, como as notas que saíram.</>,
          <>Em <strong>Para onde vai</strong>, escolha <strong>Gerência da loja</strong> (as notas vão ao gerente), uma conta bancária da empresa da loja (as notas vão ao banco para depósito) ou <strong>Outra gaveta</strong> (veja abaixo).</>,
          <>Clique em <strong>Registrar sangria</strong> e leve as notas ao destino.</>,
          "Para a gerência ou o banco, o dinheiro sai do caixa e entra no destino na hora, e a sangria aparece em Sangrias deste turno como Entrou na hora. Na loja com Pedir confirmação de quem recebe o dinheiro marcado, ela fica Aguardando até o Gestor da loja, o Gerente geral, o Dono ou o Financeiro confirmar quanto recebeu.",
        ]}
        problemas={[
          {
            quando: "“Esta conta está arquivada: escolha outra.”",
            fazer: "A conta bancária foi arquivada depois de aparecer na lista. Escolha outra conta ou a Gerência da loja.",
          },
          {
            quando: "“A conta é de outra empresa: escolha uma conta da empresa desta loja.”",
            fazer: "Só vale conta bancária da mesma empresa da loja. Escolha uma conta dela.",
          },
          {
            quando: "“Não há dinheiro suficiente para isso.”",
            fazer: "A sangria passou do que está no caixa. Diminua o valor.",
          },
          {
            quando: "“Só quem abriu o caixa ou o gestor da loja faz sangria neste turno.”",
            fazer: "O turno é de outra pessoa, numa loja com Caixa. Chame quem abriu ou o Gestor.",
          },
        ]}
      >
        <Figura id="caixa-sangria" />
      </Tarefa>

      <Subtitulo id="desfazer-sangria">Desfazer uma sangria</Subtitulo>
      <Tarefa
        paraQueServe="Devolver à gaveta uma sangria feita errada. Quem faz é quem registrou a sangria, o Gestor da loja, o Gerente geral ou o Dono. Vale para a sangria que entrou na hora ou que ainda está aguardando, com o turno aberto e o dinheiro ainda no destino. A que alguém já confirmou não se desfaz."
        passos={[
          <>Em <strong>Caixa</strong>, na aba <strong>Gavetas</strong>, no caixa aberto, ache a sangria em <strong>Sangrias deste turno</strong>.</>,
          <>Clique em <strong>Desfazer</strong> e confirme no botão <strong>Desfazer</strong>.</>,
          <>O dinheiro volta para a gaveta, a sangria fica marcada como <strong>Desfeita</strong> e nada é apagado: o relatório do turno mostra a desfeita em separado.</>,
        ]}
        problemas={[
          {
            quando: "Não aparece o botão Desfazer",
            fazer: "O botão aparece só na sangria com o selo Entrou na hora ou Aguardando, com o turno ainda aberto, para quem fez a sangria, o Gestor da loja, o Gerente geral ou o Dono. A sangria que alguém já confirmou, com valor igual ou diferente, não se desfaz, nem a que já foi desfeita. O malote do fechamento e a passagem para outra gaveta também não.",
          },
          {
            quando: "“Esta sangria já foi confirmada por quem recebeu e não pode ser desfeita.”",
            fazer: "Alguém já contou e confirmou o dinheiro. Ela fica como está.",
          },
          {
            quando: "“O dinheiro desta sangria já saiu do destino: não dá para desfazer.”",
            fazer: "A gerência ou a conta já gastou o dinheiro. Não há o que desfazer.",
          },
          {
            quando: "“A entrada desta sangria na conta já foi conciliada com o extrato: desfaça a conciliação antes.”",
            fazer: "Quem cuida do dinheiro desfaz a conciliação da linha, e depois a sangria pode ser desfeita.",
          },
        ]}
      />

      <Subtitulo>Passar dinheiro para outra gaveta</Subtitulo>
      <Tarefa
        paraQueServe="Passar troco de um caixa para outro, enquanto os dois estão com o turno aberto, na mesma empresa."
        passos={[
          <>Na linha do caixa que vai dar o troco, clique em <strong>Sangria</strong>.</>,
          <>Digite o <strong>Valor retirado (R$)</strong>.</>,
          <>Em <strong>Para onde vai</strong>, escolha o caixa que vai receber (aparece como <strong>Outra gaveta: Caixa N</strong> e o nome da loja) e, se quiser, escreva uma <strong>Observação</strong>.</>,
          <>Clique em <strong>Registrar sangria</strong>. O dinheiro sai de uma gaveta e entra na outra na hora, sem confirmação e sem virar receita nem despesa. Os dois relatórios do turno mostram o que foi enviado e o que foi recebido.</>,
        ]}
        problemas={[
          {
            quando: "A opção diz “Outra gaveta: nenhuma com o turno aberto”",
            fazer: "A outra gaveta precisa estar aberta, e de uma loja da mesma empresa. Abra o caixa dela primeiro.",
          },
          {
            quando: "Passei o valor errado",
            fazer: "A passagem entre gavetas não tem estorno: passe de volta, da gaveta que recebeu para a de origem.",
          },
        ]}
      />

      <Subtitulo>Encerrar o turno</Subtitulo>
      <Tarefa
        paraQueServe="Fechar o caixa no fim do turno: contar, separar o malote para o gerente e deixar o troco."
        passos={[
          <>Na linha do caixa aberto, clique em <strong>Encerrar</strong>.</>,
          <>Conte todo o dinheiro e digite em <strong>Valor contado (R$)</strong>.</>,
          <>Se o contado não bate com o esperado, escreva o motivo em <strong>Motivo da diferença</strong>.</>,
          <>Digite em <strong>Malote (R$)</strong> o que vai para o gerente. Em branco, nada vai. A tela mostra o <strong>Troco que fica no caixa</strong> para o próximo turno. O malote entra com a gerência na hora; só na loja que pede confirmação ele fica aguardando.</>,
          <>Clique em <strong>Encerrar o turno</strong>.</>,
          <>Imprima o fechamento em <strong>Relatório A4</strong> ou <strong>Relatório na bobina</strong> e leve junto com o malote. O papel mostra tudo o que mexeu na gaveta. <strong>Compras</strong> é o que foi pago ao fornecedor com esse dinheiro. <strong>Estornos</strong> e <strong>Outros</strong> dizem se o dinheiro entrou ou saiu. Depois clique em <strong>Concluir</strong>.</>,
        ]}
        problemas={[
          {
            quando: "“O malote não pode passar do que foi contado.”",
            fazer: "Diminua o malote. O que sobra fica de troco.",
          },
          {
            quando: "“Só quem abriu o caixa ou o gestor da loja encerra este turno.”",
            fazer: "O turno é de outra pessoa, numa loja com Caixa. Se ela foi embora sem encerrar, chame o Gestor: ele encerra com a contagem.",
          },
          {
            quando: "O Meu Dia avisa que um caixa está aberto desde um dia anterior",
            fazer: "O turno daquele caixa não foi encerrado. Ele continua valendo. Quem abriu, ou o Gestor da loja, clica em Encerrar.",
          },
        ]}
      >
        <Figura id="caixa-encerrar" />
        <Chamada tipo="atencao">
          <p>
            Basta uma pessoa ativa com a função Caixa ligada à loja para só quem abriu o caixa, ou o Gestor da loja, fazer
            sangria e encerrar aquele turno. Na loja sem ninguém com a função Caixa, qualquer pessoa da loja abre, faz
            sangria e encerra.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Confirmar o dinheiro que chegou ao gerente</Subtitulo>
      <Tarefa
        paraQueServe="Só na loja com Pedir confirmação de quem recebe o dinheiro marcado (ou quando ficou alguma entrega esperando): contar a sangria e o malote que o caixa entregou e pôr o dinheiro em Com a gerência, ou na conta bancária. É do Gestor da loja, do Gerente geral, do Dono e do Financeiro."
        passos={[
          <>Abra <strong>Caixa</strong>, na aba <strong>Gavetas</strong>, e ache <strong>Aguardando o gerente</strong> (quem só tem o Financeiro vê <strong>Aguardando confirmação</strong>). A coluna <strong>Destino</strong> diz se vai para a Gerência ou para qual conta. O Meu Dia também avisa.</>,
          <>Na linha da entrega, clique em <strong>Confirmar</strong>.</>,
          <>Conte as notas (ou confira o depósito) e digite em <strong>Valor recebido (R$)</strong>. Quando há conta, a tela diz “Confirme quanto caiu na conta” e o nome dela.</>,
          <>Se não bater com o entregue, escreva o motivo em <strong>Observação</strong>. Ele é obrigatório.</>,
          <>Clique em <strong>Confirmar o recebimento</strong>. O dinheiro passa para <strong>Com a gerência</strong> (ou para o saldo da conta bancária, em Caixa), e a diferença entra no resultado como Diferença de caixa.</>,
        ]}
        problemas={[
          {
            quando: "“Esta entrega já foi confirmada.”",
            fazer: "Outra pessoa confirmou antes. Recarregue a tela.",
          },
        ]}
      >
        <Figura id="caixa-entregas" />
        <p>
          O botão <strong>Relatório do turno</strong>, na mesma linha, mostra o fechamento do caixa que mandou o dinheiro.
        </p>
      </Tarefa>

      <Subtitulo>Levar o dinheiro da gerência ao banco</Subtitulo>
      <Tarefa
        paraQueServe="Registrar o dinheiro da gerência que foi depositado no banco. É do Gestor da loja, do Gerente geral e do Dono."
        passos={[
          <>Em <strong>Caixa</strong>, na aba <strong>Transferências</strong>, clique no botão <strong>Transferir dinheiro</strong>.</>,
          <>Em <strong>De</strong>, escolha a gerência da loja (Com a gerência). Em <strong>Para</strong>, escolha a conta bancária.</>,
          <>Digite o <strong>Valor (R$)</strong> e, se quiser, uma <strong>Observação</strong>.</>,
          <>Clique em <strong>Transferir</strong>. O dinheiro muda de lugar e não vira receita nem despesa.</>,
        ]}
        problemas={[
          {
            quando: "O sistema recusa porque não há dinheiro suficiente",
            fazer: "A transferência não passa do que está com a gerência.",
          },
          {
            quando: "O caixa não aparece como origem da transferência",
            fazer: "É assim mesmo: o dinheiro do caixa não se transfere. Ele sai pela sangria (para a gerência, o banco ou outra gaveta) ou pelo malote.",
          },
        ]}
      />

      <Subtitulo id="entre-empresas">Dinheiro entre empresas do grupo</Subtitulo>
      <Tarefa
        paraQueServe="Passar dinheiro da conta bancária de uma empresa para a conta de outra empresa do mesmo grupo, com ou sem a obrigação de devolver. É do Dono e do Financeiro, e só aparece quando a conta tem mais de uma empresa."
        passos={[
          <>Em <strong>Caixa</strong>, clique em <strong>Entre empresas</strong>, no alto da tela. Depois clique em <strong>Transferir entre empresas</strong>.</>,
          <>Escolha a <strong>Conta de saída</strong> e a <strong>Conta de entrada</strong>. A de entrada só lista contas de outra empresa. Digite o <strong>Valor (R$)</strong>.</>,
          <>Em <strong>Tem obrigação de devolver?</strong>, escolha <strong>Sim</strong> para um empréstimo ou <strong>Não</strong> para o dinheiro que não volta. Com <strong>Sim</strong>, preencha as <strong>Parcelas da devolução</strong>: o vencimento e o valor de cada uma, somando o valor da transferência. Com uma parcela só, o valor pode ficar em branco.</>,
          <>Se o banco cobrou <strong>Tarifa do banco (R$)</strong>, digite o valor. Ela sai da conta de saída e vira despesa em Tarifas bancárias. Se a empresa tem mais de uma loja, escolha a <strong>Loja da tarifa</strong>.</>,
          <>Clique em <strong>Transferir</strong>. O dinheiro sai de uma conta e entra na outra. Não vira receita nem despesa de ninguém. Com obrigação de devolver, a empresa de saída passa a ter um <strong>a receber</strong> e a de entrada um <strong>a pagar</strong>, do mesmo valor.</>,
          <>Para <strong>devolver</strong>, na tabela da <strong>Posição por par de empresas</strong>, clique em <strong>Devolver</strong> na parcela a pagar. O valor já vem com o que falta e pode ser menor (devolução em parte). A data é a do dinheiro: hoje, ou um dia que já passou.</>,
          <>Para <strong>estornar</strong>, na aba <strong>Transferências</strong>, na seção <strong>Transferências e devoluções do período</strong>, clique em <strong>Estornar</strong> na linha e escreva o <strong>Motivo</strong>. Estornar uma devolução reabre os dois títulos. Estornar uma transferência devolve o dinheiro à conta de onde saiu e cancela os títulos dela.</>,
        ]}
        problemas={[
          {
            quando: "Não vejo o botão Entre empresas",
            fazer: "Ele só aparece para o Dono e o Financeiro, e só quando a conta tem mais de uma empresa. Com uma empresa só, a tela diz que só há uma empresa.",
          },
          {
            quando: "“As parcelas somam R$ ..., e a transferência é de R$ ...”",
            fazer: "A soma das parcelas precisa ser igual ao valor da transferência. Confira os valores e os vencimentos.",
          },
          {
            quando: "A devolução recusa o valor, embaixo do campo Valor (R$)",
            fazer: "O valor passou do que ainda falta devolver. A parcela mostra o Em aberto: digite no máximo esse valor.",
          },
          {
            quando: "A devolução recusa a data, embaixo da Data da devolução",
            fazer: "A data não pode ser futura. Escolha hoje ou um dia que já passou.",
          },
          {
            quando: "Não consigo estornar a transferência: o sistema manda estornar a devolução",
            fazer: "A transferência já teve uma devolução. Estorne primeiro a devolução, na linha dela, e depois a transferência.",
          },
          {
            quando: "“Este título é entre empresas: devolva pela tela Entre empresas.”",
            fazer: "O título entre empresas não se baixa em A pagar nem em A receber. Ele só anda pela devolução, em Caixa > Entre empresas.",
          },
        ]}
      >
        <Figura id="entre-empresas-posicao" />
        <Figura id="entre-empresas-transferir" />
        <Figura id="entre-empresas-devolver" />
        <Chamada tipo="saiba">
          <p>
            A posição é sempre vista do lado de uma empresa, e os pares nunca são somados: <strong>A frente a B</strong> e{" "}
            <strong>B frente a A</strong> aparecem separados. O título entre empresas não entra em A receber, em A pagar nem
            no Financeiro da fazenda. O botão <strong>Baixar CSV</strong> leva a posição para a planilha. No extrato da conta,
            o movimento diz <strong>Transferência entre empresas</strong> e o nome da outra empresa.
          </p>
        </Chamada>
        <Chamada tipo="saiba">
          <p>
            Quando as duas empresas se devem, em vez de devolver com dinheiro, use a seção <strong>Encontro de contas</strong>,
            na mesma tela: marque os títulos a receber e a pagar da empresa, deixe os dois lados somarem o mesmo valor e
            confirme. Cada baixa se repete no título da outra empresa, o encontro ganha um número e, na tabela de títulos, a
            baixa diz <strong>Encontro de contas nº ...</strong>. O passo a passo está em{" "}
            <Link className="underline" href={`${B}/dinheiro#encontro-de-contas`}>Financeiro, Encontro de contas</Link>.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Contas bancárias e PIX</Subtitulo>
      <Tarefa
        paraQueServe="Cadastrar as contas do banco, dizer em quais lojas cada uma aparece no Caixa e em quais recebe PIX. O cadastro é do Dono e do Financeiro."
        passos={[
          <>Em <strong>Caixa</strong>, na aba <strong>Contas</strong>, clique em <strong>Nova conta</strong>.</>,
          <>Dê um <strong>identificador</strong> (o nome que você reconhece, como o nome do banco e da agência).</>,
          <>Em <strong>Lojas desta conta</strong>, deixe <strong>Todas as lojas</strong> ou escolha <strong>Só estas</strong> e marque as lojas da empresa da conta. Isso só muda onde a conta aparece no Caixa: não muda para onde vai o dinheiro das vendas.</>,
          <>Se quiser, preencha o <strong>Banco</strong>, o <strong>CNPJ</strong> e o <strong>Favorecido</strong> (quem aparece como dono da conta).</>,
          <>Em <strong>Disponível para PIX em</strong>, escolha <strong>Todas as lojas</strong>, <strong>Lojas escolhidas</strong> ou <strong>Não recebe PIX</strong>.</>,
          <>Com <strong>Lojas escolhidas</strong>, marque as lojas onde a conta vale.</>,
          <>Clique em <strong>Cadastrar conta</strong>. A tabela mostra o CNPJ, o favorecido e onde a conta vale.</>,
        ]}
        problemas={[
          {
            quando: "O CNPJ é recusado: “CNPJ inválido. Confira os 14 caracteres.”",
            fazer: "Confira cada posição. O sistema aceita o CNPJ só de números e também o CNPJ com letras da Receita.",
          },
          {
            quando: "Não consigo tirar uma loja da conta que é a PIX dela",
            fazer: "A conta PIX da loja precisa estar liberada para a loja, e o sistema diz qual é a loja. Troque a conta PIX daquela loja antes de tirá-la da lista.",
          },
        ]}
      >
        <Animacao id="conta-pix-cadastrar" />
        <Chamada tipo="saiba">
          <p>
            A liberação vale só para escolher a conta do PIX, na venda e no fiado. Cartão, boleto, cheque, pagamentos e
            saldo inicial seguem aceitando qualquer conta ativa. Para o cliente nada muda: o orçamento, a venda A4 e o
            cupom mostram só “PIX”.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo>Mais de um caixa na loja</Subtitulo>
      <Tarefa
        paraQueServe="Trabalhar com duas gavetas ao mesmo tempo, cada uma com o seu troco."
        passos={[
          <>O Gestor cria o caixa novo em <Link className="underline" href={`${B}/configuracoes`}>Configurações</Link>, com o botão <strong>Novo caixa</strong>. Toda loja nasce com o Caixa 1.</>,
          "Cada caixa abre, faz sangria e encerra separado, e tem no máximo um turno aberto.",
          <>Com dois caixas abertos, o balcão mostra o campo <strong>Caixa</strong> para escolher onde a venda cai. Vem marcado o caixa que você abriu.</>,
          "O valor no alto do cartão da loja é o dinheiro nas gavetas: só o dinheiro em espécie dos caixas dela.",
          <>Em cada caixa aberto, <strong>Vendas do turno</strong> mostra o total vendido no turno, separado por forma (dinheiro, PIX, cartão, cheque, boleto, fiado). Só a parte em dinheiro está na gaveta: o PIX cai na conta, o cartão fica a receber da maquininha e o fiado fica a receber do cliente.</>,
        ]}
        problemas={[
          {
            quando: "Vendi o dia todo e o valor no alto do cartão está zerado.",
            fazer: <>Esse valor é só o dinheiro em espécie. Veja <strong>Vendas do turno</strong> no caixa aberto: as vendas em PIX, cartão e fiado aparecem lá, e o PIX também no saldo da conta, em Contas bancárias.</>,
          },
          {
            quando: "“Há mais de um caixa aberto. Escolha o caixa.”",
            fazer: <>Escolha no campo <strong>Caixa</strong> a gaveta em que o dinheiro entra.</>,
          },
        ]}
      />

      <Subtitulo id="cartao-e-cheques">Cartão a receber e cheques</Subtitulo>
      <Tarefa
        paraQueServe="Acompanhar o dinheiro que está a caminho."
        passos={[
          <>Abra <strong>Caixa</strong>, na aba <strong>A receber</strong>: o cartão, os cheques e os boletos ficam todos nela.</>,
          <>Em <strong>A receber do cartão</strong>, veja cada parcela com a adquirente, a data e o valor líquido, já sem a taxa. Quando a data chega, ela entra no saldo da conta sozinha. A data e o valor que aparecem são os que de fato vão cair: numa parcela antecipada, a data da antecipação e o líquido depois do custo, com o selo <strong>Antecipada</strong>. Aqui o cartão é só para leitura.</>,
          <>Para <strong>Antecipar</strong> parcelas, ver as <strong>Antecipações</strong> feitas e usar o <strong>Conferir o dia</strong>, vá a <Link className="underline" href={`${B}/dinheiro#a-receber`}>Financeiro › A receber</Link>, aba <strong>Cartões</strong>. Isso é de quem gere a loja da parcela ou cuida do dinheiro.</>,
          <>Em <strong>Cheques</strong>, cada cheque passa por: recebido, depositado, compensado ou devolvido. Ele pode também ser <strong>reapresentado</strong> (o banco devolveu e vai apresentar de novo) ou <strong>repassado</strong> a um fornecedor. As abas <strong>Toda a carteira</strong>, <strong>Na carteira</strong>, <strong>Reapresentados</strong>, <strong>Depositados</strong> e <strong>Repassados</strong> filtram a lista.</>,
          <>Todo cheque precisa de nove dados: banco, agência, conta, número, nome e <strong>CPF ou CNPJ do emitente</strong>, valor, bom para e o cliente que o entregou. A observação é opcional. O CPF ou CNPJ aceita pontos e traço, e o sistema confere os dígitos. O cheque registrado na venda ou no recebimento do fiado sem algum desses dados aparece com o selo <strong>A completar</strong>. Clique em <strong>Completar</strong> e preencha o que tiver; dá para completar aos poucos. Depois de completo, o botão vira <strong>Corrigir</strong>, enquanto o cheque não for depositado. Completam o Gestor da loja do cheque, o Financeiro, o Gerente geral e o Dono.</>,
          <>Na carteira, primeiro os cheques sem bom para, depois os que têm a data mas falta número ou banco, cada grupo na ordem em que foi lançado. O cheque <strong>A completar</strong> não se deposita. Sem o bom para, ele fica fora do vencido, do a vencer e da Projeção, mas conta no que o cliente deve. Em <strong>Financeiro</strong> › <strong>Hoje</strong>, o cartão <strong>Cheques a completar</strong> mostra quantos faltam.</>,
          <>Quando você deposita um cheque, escolha a conta. Quando o banco compensa, clique em <strong>Compensou</strong>. O Financeiro, o Gerente geral e o Dono podem pôr em <strong>Data em que caiu</strong> o dia em que o dinheiro caiu no banco, para o extrato bater. Data depois de hoje aparece no fim do extrato da conta, depois de <strong>Daqui para frente</strong>, com o saldo projetado linha a linha, e só entra no saldo quando o dia chega.</>,
          <>Se o banco devolver o cheque mas ele vai ser apresentado de novo, use <strong>Devolução temporária</strong> no cheque depositado: informe a <strong>Nova previsão de depósito</strong> e o <strong>Motivo da devolução</strong>. O cheque volta para a carteira como <strong>Reapresentado</strong> (com “Voltou do banco N vezes”), pode ser depositado outra vez, e a dívida do cliente continua quitada. Se não vai haver nova apresentação, use <strong>Voltou de vez</strong>: a dívida reabre no fiado do cliente, uma vez só, mesmo que o cheque já tenha voltado antes. Depois de <strong>Voltou de vez</strong> o cheque não volta à carteira.</>,
          <>Cheque entregue a um fornecedor (veja <Link className="underline" href={`${B}/a-pagar#contas`}>Contas: pagar a conta de uma compra</Link>) fica em <strong>Repassados</strong>, com o nome do fornecedor. Se o fornecedor devolver o cheque, clique em <strong>Repassado voltou</strong> e diga o motivo: a conta do fornecedor volta a ficar em aberto e a dívida volta para o fiado do cliente, tudo de uma vez e sem mexer em dinheiro.</>,
          <>Em <strong>Boletos</strong>, filtre por <strong>Abertos</strong>, <strong>Vencidos</strong>, <strong>Pagos</strong> ou <strong>No fiado</strong>. Quando o banco pagar, clique em <strong>Boleto pago</strong> e escolha a conta e a <strong>Data em que caiu</strong> (até 31 dias para trás ou para frente; data depois de hoje aparece no fim do extrato, depois de Daqui para frente, fora do saldo de hoje). Se o banco cobrou juros ou deu desconto, digite em <strong>Valor pago</strong> o que entrou de verdade: a diferença aparece na linha do boleto e no Resultado da loja. Se o cliente não pagou, clique em <strong>Mandar para o fiado</strong> e diga o motivo: a dívida reabre no fiado dele.</>,
        ]}
      >
        <Figura id="caixa-cartao-cheques" />
      </Tarefa>
    </div>
  );
}

export function ParteDeHistorico() {
  return (
    <Tarefa
      paraQueServe="Descobrir quem fez cada coisa no Empório e quando, inclusive o que mudou numa edição."
      passos={[
        <>Abra <strong>Histórico</strong>. O Dono e o Gerente geral veem tudo. O Gestor vê as lojas dele. O Vendedor e o Caixa não veem.</>,
        <>Use o período (<strong>Todo o período</strong>, os atalhos ou <strong>Escolher</strong>), a <strong>Pessoa</strong> e o <strong>Tipo de ação</strong>, e clique em <strong>Filtrar</strong>. <strong>Limpar</strong> volta a tudo. Quem tem mais de uma loja limita a lista pelo botão <strong>Loja</strong>, no alto da tela.</>,
        "Cada linha diz quem, quando, em que loja e o quê. Nas edições, mostra o antes e o depois.",
      ]}
      problemas={[
        {
          quando: "Não aparece a consulta que eu fiz",
          fazer: "O Histórico guarda só o que alterou alguma coisa. Quem apenas olhou, ou tentou algo que foi recusado, não entra.",
        },
      ]}
    >
      <Figura id="historico-filtros" />
      <Chamada tipo="saiba">
        <p>O Histórico só recebe registros novos. Nada nele é apagado nem editado, e ele é guardado para sempre.</p>
      </Chamada>
    </Tarefa>
  );
}
