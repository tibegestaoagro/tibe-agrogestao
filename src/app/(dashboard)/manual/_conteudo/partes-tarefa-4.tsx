import Link from "next/link";
import { Chamada } from "../_components/chamada";
import { Figura } from "../_components/figura";
import { Subtitulo, Tarefa } from "../_components/tarefa";
import { BASE_DO_EMPORIO } from "./indice";

const B = BASE_DO_EMPORIO;

/** Financeiro: Hoje, A receber, Aprovações e a conferência com o banco. */
export function ParteDeDinheiro() {
  return (
    <div className="space-y-2">
      <p>
        <strong>Financeiro</strong> é um grupo do menu de <strong>Meu Empório</strong>, com oito telas: <strong>Hoje</strong>,{" "}
        <strong>Caixa</strong>, <strong>A receber</strong>, <strong>A pagar</strong>, <strong>Encontro de contas</strong>, <strong>Aprovações</strong>, <strong>Fechamentos</strong> e <strong>Centros de custo</strong>. Hoje, A
        receber e Aprovações são de quem cuida do dinheiro das lojas: o Financeiro, o Gerente geral e o Dono. O Financeiro é uma
        função da Equipe, sem loja fixa e sem balcão, e vê só o Meu Empório. O Caixa está em{" "}
        <Link className="underline" href={`${B}/caixa`}>Caixa</Link>, o A pagar em{" "}
        <Link className="underline" href={`${B}/a-pagar`}>A pagar e despesas</Link>, e os Centros de custo em{" "}
        <Link className="underline" href={`${B}/centros-de-custo`}>Centros de custo</Link>.
      </p>
      <Chamada tipo="saiba">
        <p>
          Quem tem mais de uma loja escolhe a loja no botão <strong>Loja</strong>, no alto da tela (ele mostra “Loja: Todas”
          ou o nome da loja). Hoje, A receber e A pagar obedecem a ele. <strong>Aprovações</strong> não:
          mostra sempre tudo o que você alcança. O <strong>Caixa</strong> tem o próprio seletor,{" "}
          <strong>Filtrar por loja</strong>, no alto da tela. Quem tem uma loja só não vê o botão <strong>Loja</strong>.
        </p>
      </Chamada>

      <Subtitulo id="hoje">Hoje</Subtitulo>
      <Tarefa
        paraQueServe="Saber onde está o dinheiro das lojas agora, o que pagar e o que receber, sem abrir loja por loja."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Hoje</strong>. Quem tem só a função Financeiro já cai aqui ao entrar.</>,
          <>O cartão <strong>Posição de caixa</strong> mostra cada gaveta, a gerência de cada loja e cada conta bancária, com o <strong>Total</strong>. O link <strong>Ver as posições e o extrato</strong> leva ao Caixa.</>,
          <>Os cartões <strong>Vence hoje a pagar</strong>, <strong>Vence hoje a receber</strong> e <strong>Fiado vencido</strong> mostram o que pede ação hoje. Cada um tem um link para a tela que resolve.</>,
          <>Alguns cartões só aparecem quando há o que fazer: <strong>Esperando aprovação</strong>, <strong>A conferir com o banco</strong>, <strong>Cheques a completar</strong> e <strong>Cartão a conferir</strong>. Clique no link do cartão e você cai direto nas linhas.</>,
        ]}
        problemas={[
          {
            quando: "Falta um cartão que eu vi ontem",
            fazer: "Os quatro cartões de aviso somem quando não há nada a fazer. É bom sinal.",
          },
        ]}
      >
        <Figura id="financeiro-hoje" />
      </Tarefa>

      <Subtitulo id="a-receber">A receber</Subtitulo>
      <Tarefa
        paraQueServe="Ver tudo o que ainda vai entrar, separado por tipo, e dar baixa no que chegou."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>A receber</strong>. No alto, quatro cartões somam <strong>Vencido</strong>, <strong>Vence hoje</strong>, <strong>A vencer</strong> e <strong>Recebido no período</strong>. Clique num deles para filtrar a aba aberta; o <strong>Recebido no período</strong> abre a aba <strong>Recebidas</strong>.</>,
          <>Abaixo do período (escolha um atalho ou use <strong>Escolher</strong>, com <strong>De</strong> e <strong>Até</strong>), ficam as cinco abas: <strong>Fiado</strong>, <strong>Cheques</strong>, <strong>Boletos</strong>, <strong>Cartões</strong> e <strong>Vencidos</strong>. Cada nome traz o total da aba.</>,
          <>Em <strong>Fiado</strong>, a lista abre por título (veja <Link className="underline" href={`${B}/dinheiro#receber-por-titulo`}>Receber por título</Link>). Na vista <strong>Por cliente</strong>, digite o nome, o CPF ou o telefone em <strong>Buscar cliente</strong> para achar quem deve. Na linha do cliente, clique em <strong>Receber</strong>. Digite o valor (pode ser parcial) e escolha a loja que recebe. O Financeiro recebe só por Pix, na conta da loja; o dinheiro em espécie entra na gaveta, com o Vendedor ou o Caixa. A entrada aparece no extrato da conta como <strong>Fiado recebido</strong>. Se o recebimento foi lançado por engano, o Dono, o Gerente geral e o Financeiro o estornam na ficha do cliente, em <strong>Recebimentos</strong>: veja <Link className="underline" href={`${B}/fiado#estornar-recebimento`}>Fiado</Link>.</>,
          <>Em <strong>Cheques</strong>, cada cheque passa por recebido, depositado, compensado ou devolvido, e pode ser reapresentado (o banco devolveu e vai apresentar de novo) ou repassado a um fornecedor. O cheque com o selo <strong>A completar</strong> ainda não tem banco, agência, conta, número, emitente, CPF ou CNPJ do emitente ou bom para: clique em <strong>Completar</strong>. Ele não se deposita nem se repassa enquanto falta dado. As ações <strong>Devolução temporária</strong>, <strong>Voltou de vez</strong> e <strong>Repassado voltou</strong> estão em <Link className="underline" href={`${B}/caixa#cartao-e-cheques`}>Cartão a receber e cheques</Link>.</>,
          <>Para achar o que já entrou, abra a aba <strong>Recebidas</strong>, a última do A receber, e digite em <strong>Cliente ou pessoa</strong>, sem se preocupar com acento ou maiúscula. A lista traz o <strong>Valor da conta</strong> e o <strong>Recebido</strong>, e o <strong>Total recebido no filtro</strong> aparece quando há busca.</>,
          <>Em <strong>Boletos</strong>, filtre por <strong>Abertos</strong>, <strong>Vencidos</strong>, <strong>Pagos</strong> ou <strong>No fiado</strong>. Quando o banco pagar, clique em <strong>Boleto pago</strong>. Se o cliente não pagou, clique em <strong>Mandar para o fiado</strong>.</>,
          <>Em <strong>Cartões</strong>, cada parcela mostra a bandeira, a data e o líquido, com um estado: <strong>Prevista</strong>, <strong>A conferir</strong>, <strong>Atrasada</strong> ou <strong>Conferida</strong>. É aqui que se antecipa e que se confere o cartão (veja abaixo).</>,
          <>Em <strong>Vencidos</strong>, ficam os clientes com fiado atrasado, do mais atrasado ao menos, com o valor, há quantos dias e em quais lojas. Para ver só uma faixa de atraso, use <strong>Filtrar por tempo de atraso</strong>. Clique em <strong>Cobrar no WhatsApp</strong>, confira a mensagem (ela já vem com o nome e o valor, e dá para editar) e clique em <strong>Abrir o WhatsApp</strong>. A cobrança fica registrada: a linha mostra <strong>Cobrado em</strong> com a data.</>,
        ]}
        problemas={[
          {
            quando: "“Receber em dinheiro” não aparece, ou é recusado",
            fazer: "O Financeiro recebe fiado só por Pix. Dinheiro é na gaveta da loja, com o Vendedor ou o Caixa e o turno aberto.",
          },
          {
            quando: "O cliente aparece com “Sem telefone no cadastro”",
            fazer: <>Em <strong>Vencidos</strong>, clique em <strong>Completar em Clientes</strong>, cadastre o telefone e volte.</>,
          },
          {
            quando: "O cheque aparece com o selo A completar",
            fazer: "Ele foi registrado na venda sem número, banco ou bom para. Clique em Completar e preencha o que tiver. O cartão Cheques a completar, em Hoje, leva direto a eles.",
          },
        ]}
      >
        <Figura id="financeiro-cobranca" />
      </Tarefa>

      <Subtitulo id="receber-por-titulo">Receber por título</Subtitulo>
      <Tarefa
        paraQueServe="Receber o título certo: marcar na lista a venda, a parcela ou a conta que o cliente pagou, e dar baixa só nela. É do Dono, do Gerente geral, do Financeiro e de quem recebe na loja."
        passos={[
          <>Em <strong>A receber</strong>, na aba <strong>Fiado</strong>, a lista já abre <strong>Por título</strong>: uma linha para cada venda no fiado, cada parcela de acordo e cada conta a receber, com <strong>Documento</strong>, <strong>Emissão</strong>, <strong>Vencimento</strong>, <strong>Cliente</strong>, <strong>Loja</strong>, <strong>Valor</strong>, <strong>Recebido</strong>, <strong>Em aberto</strong> e <strong>Situação</strong> (Vencido, Vence hoje ou A vencer). A lista abre pelo vencimento mais antigo. Clique no nome de uma coluna para ordenar, e de novo para inverter.</>,
          <>Em <strong>Buscar título</strong>, digite o cliente, o CPF ou CNPJ, o telefone ou o número da venda. Os cartões do alto (<strong>Vencido</strong>, <strong>Vence hoje</strong>, <strong>A vencer</strong>) e a loja do topo também valem aqui. No rodapé, <strong>Total em aberto</strong> soma a lista e <strong>Marcado</strong> soma o que você marcou.</>,
          <>Marque a caixinha de cada título que o cliente pagou (ou a do cabeçalho, para marcar todos). Clique em <strong>Receber os marcados</strong>. Cada título aparece com o valor <strong>Em aberto</strong> já digitado. Para receber só uma parte de um título, digite o valor menor: ele fica parcial, com o resto em aberto. Quem pode dar desconto vê, em cada título, <strong>Desconto e encargos deste título</strong>.</>,
          <>Escolha <strong>Como pagaram</strong>: <strong>Dinheiro</strong> (só o vendedor da loja), <strong>PIX</strong>, <strong>Transferência ou depósito</strong> ou <strong>Cheque</strong>. Na transferência, escolha em <strong>Conta onde entrou</strong> qualquer conta bancária ativa da empresa da loja. No cheque, digite os dados dele uma vez só, e ele vale para todos os títulos marcados: por isso o cheque só aparece quando os títulos são do mesmo cliente, e fica na carteira até compensar.</>,
          <>Confira a <strong>Loja que recebe</strong> e, no dinheiro, o caixa. Clique em <strong>Receber</strong>. O dinheiro abate exatamente os títulos marcados: marcar só a venda mais nova deixa a mais antiga do mesmo cliente intacta. Para desfazer, estorne o recebimento inteiro.</>,
          <>Com <strong>Loja: Todas</strong> no alto da tela, a lista vem em blocos por loja: cada bloco tem o nome da loja e o subtotal dela, e o <strong>Total geral</strong> fecha a lista. Com uma loja escolhida, a lista fica como antes. O botão <strong>Imprimir</strong> abre, em outra aba, a folha A4 com a mesma lista e os mesmos filtros da tela (período, loja, empresa e subcentro). Com o período <strong>Hoje</strong>, é o relatório do dia.</>,
          <>Para ver tudo de um cliente numa linha só, ou para prever data, arquivar conta ou receber com vários meios, clique em <strong>Por cliente</strong>, acima da lista. Nessa vista a lista não vem em blocos por loja. O recebimento também aceita <strong>Transferência ou depósito</strong>. Quem tem mais de uma empresa filtra a lista por <strong>Empresa</strong>. O endereço dessa vista termina em <code>?modo=cliente</code>, e <strong>Por título</strong> volta à lista de títulos.</>,
        ]}
        problemas={[
          {
            quando: "O botão Receber os marcados está desligado e aparece “Marque títulos de uma loja só.”",
            fazer: "O recebimento entra numa loja só. Desmarque os títulos de uma das lojas e receba em duas vezes.",
          },
          {
            quando: "“... o valor passa do que falta”, embaixo de Valor a receber por título",
            fazer: "O valor digitado é maior que o Em aberto daquele título. Digite no máximo o que falta. Só quem pode dar desconto passa do aberto, e é pelo campo Desconto e encargos.",
          },
          {
            quando: "A conta a receber de um cliente aparece uma vez só, e a de “outro” também",
            fazer: "É assim mesmo: cada título aparece uma única vez, tenha cliente ou não. O Total em aberto da lista é o do fiado dos clientes mais as contas avulsas sem cliente.",
          },
        ]}
      >
        <Figura id="receber-por-titulo" />
        <Figura id="receber-titulos-marcados" />
      </Tarefa>

      <Subtitulo id="conta-a-receber">Conta a receber manual</Subtitulo>
      <Tarefa
        paraQueServe="Cadastrar um valor que alguém vai pagar depois, em uma ou mais parcelas, sem ter vendido nada no balcão: um contrato, um serviço, um animal vendido a prazo."
        passos={[
          <>Em <strong>A receber</strong>, na aba <strong>Fiado</strong>, clique em <strong>Nova conta a receber</strong>. O botão é do Gestor da loja, do Financeiro, do Gerente geral e do Dono.</>,
          <>Escolha a <strong>Loja</strong> e <strong>Quem vai pagar</strong>: <strong>Cliente do Empório</strong> (use <strong>Escolher cliente</strong>) ou <strong>Outro (nome livre)</strong>, e então digite o <strong>Nome de quem deve</strong>. Preencha a <strong>Descrição</strong>, o <strong>Subcentro de receita</strong>, o <strong>Valor total</strong> e a <strong>Emissão</strong>. O <strong>Documento</strong> (o número do contrato, da nota ou do recibo) e a <strong>Observação</strong> são opcionais.</>,
          <>Em <strong>Parcelas</strong>, digite quantas em <strong>Dividir em</strong> e clique em <strong>Dividir em N parcelas</strong>. A primeira vence na emissão, as outras de mês em mês, e a sobra de centavos vai para a última. Cada parcela mostra o <strong>Valor da parcela</strong> e o <strong>Vencimento da parcela</strong>, que você pode mudar. A linha <strong>Soma das parcelas</strong> diz <strong>Fecha.</strong> ou <strong>Não fecha ainda.</strong>: a conta só é criada quando a soma bate com o valor total.</>,
          <>Clique em <strong>Criar conta a receber</strong>. Se o devedor é um cliente, cada parcela aparece na linha dele no <strong>Fiado</strong> (por exemplo, “Parcela 2/3, NF 123”), conta no que ele deve e no limite de crédito, e fica na ficha dele. Se é <strong>Outro</strong>, as parcelas aparecem na seção <strong>Contas a receber avulsas</strong>, logo abaixo do fiado, com o nome, o selo <strong>Parcela 2/3</strong> e o vencimento.</>,
          <>Para receber, clique em <strong>Receber</strong> na linha do cliente (como no fiado) ou, no devedor <strong>Outro</strong>, na linha da parcela: digite o valor (pode ser parcial), escolha <strong>Como pagou</strong> (dinheiro na gaveta ou PIX na conta da loja) e clique em <strong>Registrar recebimento</strong>. Só a parcela recebida muda: as outras seguem abertas.</>,
          <>Para tirar a conta da lista (lançada por engano, por exemplo), clique em <strong>Arquivar</strong> e escreva o <strong>Motivo</strong>. Marque <strong>Arquivar também as outras parcelas deste grupo</strong> para arquivar de uma vez as que seguem abertas e sem recebimento. Nada é apagado: a conta sai da lista e fica em <strong>Arquivadas</strong>, e o histórico guarda quem arquivou.</>,
          <>Para ver o que foi arquivado, clique em <strong>Arquivadas</strong>, acima da lista. A tela mostra a <strong>Conta</strong>, o <strong>Valor</strong>, o <strong>Vencimento</strong>, quando foi <strong>Arquivada em</strong> e o <strong>Motivo</strong>. Para trazer a conta de volta, clique em <strong>Voltar para a lista</strong> na linha dela. <strong>Voltar para as contas</strong> leva de novo à lista normal.</>
        ]}
        problemas={[
          {
            quando: "“As parcelas somam R$ X e o valor da conta é R$ Y”",
            fazer: "A soma das parcelas precisa ser igual ao valor total. Ajuste o valor de uma parcela, ou clique de novo em Dividir em N parcelas para refazer as linhas.",
          },
          {
            quando: "O botão Arquivar não aparece",
            fazer: "A parcela já recebeu alguma coisa. Arquivar vale só para parcela sem recebimento: para desfazer um recebimento, estorne-o. O lançamento direto também não se arquiva: estorne a baixa dele.",
          },
          {
            quando: "A conta que cadastrei não mudou o Resultado da loja",
            fazer: "É de propósito. A conta a receber manual não entra no Resultado da Loja nesta versão: ela vale no que o cliente deve, no A receber e na projeção.",
          },
        ]}
      >
        <Figura id="conta-a-receber-nova" />
      </Tarefa>

      <Subtitulo id="previsao">Prever quando a conta será liquidada</Subtitulo>
      <Tarefa
        paraQueServe="Dizer quando uma conta atrasada ou combinada vai mesmo ser paga ou recebida, para o fluxo projetado cair na semana certa."
        passos={[
          <>Clique em <strong>Prever</strong>: em <strong>A receber</strong>, aba Fiado, vista <strong>Por cliente</strong>, na linha do cliente ou da conta avulsa; em <strong>A pagar</strong>, na linha da conta; ou na ficha do cliente, no topo. O Gestor da loja não abre o A receber: ele prevê pela ficha do cliente ou pelo A pagar. Quem tem mais de uma conta aberta escolhe qual em <strong>Conta</strong>.</>,
          <>Escolha a <strong>Data prevista</strong> (hoje ou depois: a previsão não vai ao passado) e escreva o <strong>Motivo</strong>, que é obrigatório e fica no Histórico. Clique em <strong>Salvar previsão</strong>.</>,
          <>A linha passa a mostrar <strong>Previsto</strong> e a data, ao lado do vencimento. O vencimento não muda, e a cobrança segue pelo vencimento: só o <strong>Fluxo projetado</strong> lê a previsão.</>,
          <>Para tirar a previsão, abra <strong>Prever</strong> de novo, clique em <strong>Limpar previsão</strong> e escreva o motivo.</>,
          <>Em <strong>Estatísticas</strong> › <strong>Financeiro</strong>, uma conta cuja data (a previsão, ou o vencimento quando não há previsão) já passou sai das semanas e vai para a faixa <strong>Atrasados sem previsão</strong>: veja <Link className="underline" href={`${B}/estatisticas#dinheiro`}>Estatísticas</Link>.</>,
        ]}
        problemas={[
          {
            quando: "“A previsão não pode ser antes de hoje”",
            fazer: "Escolha hoje ou uma data à frente. Uma previsão que já passou não diz nada sobre o futuro: para uma conta atrasada, combine a nova data e registre.",
          },
          {
            quando: "O botão Prever não aparece",
            fazer: "Prever é do Gestor da loja, do Financeiro, do Gerente geral e do Dono. O Vendedor e o Caixa não preveem.",
          },
        ]}
      >
        <Figura id="prever-titulo" />
      </Tarefa>

      <Subtitulo id="lancamento-direto">Lançamento direto</Subtitulo>
      <Tarefa
        paraQueServe="Registrar uma entrada ou uma saída de dinheiro que já aconteceu, sem passar por A pagar nem por A receber: uma sobra no caixa, uma compra paga na hora."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Hoje</strong> e clique em <strong>Lançamento direto</strong>. Só o Financeiro, o Gerente geral e o Dono veem o botão.</>,
          <>Escolha a <strong>Loja</strong> e o <strong>Tipo</strong>: <strong>Entrada</strong> ou <strong>Saída</strong>. Preencha a <strong>Data</strong> (na gaveta é sempre hoje), o <strong>Valor</strong>, a <strong>Descrição</strong> e o <strong>Subcentro</strong> (de receita na entrada, de despesa na saída). Em <strong>Quem pagou</strong> (entrada) ou <strong>Para quem</strong> (saída), diga se foi um cliente, um fornecedor ou um nome livre, se quiser.</>,
          <>Escolha <strong>Onde o dinheiro entra</strong> (ou <strong>De onde sai o dinheiro</strong>): a gaveta da loja, com o caixa do turno aberto, ou uma conta bancária. Clique em <strong>Lançar</strong>.</>,
          <>Se a saída deixar uma conta bancária negativa, o painel mostra o aviso com o saldo de agora e o de depois, e o botão vira <strong>Confirmar mesmo assim</strong>. Nada foi lançado até você confirmar. Saída da gaveta sem dinheiro suficiente é recusada.</>,
          <>O lançamento entra já liquidado, com o selo <strong>Lançamento direto</strong>: em <strong>A pagar</strong>, na aba <strong>Pagas</strong> (saídas), e em <strong>A receber</strong>, na aba <strong>Recebidas</strong> (entradas). O cartão <strong>Recebido no período</strong> não soma a entrada direta, e a nota do cartão diz quanto ficou de fora.</>,
          <>Para desfazer, clique em <strong>Estornar</strong> na linha (ou na ficha do lançamento), escreva o <strong>Motivo</strong> e confirme. O dinheiro volta exatamente como estava e o lançamento fica cancelado, sem sobrar conta pendente em A pagar nem em A receber.</>,
        ]}
        problemas={[
          {
            quando: "O botão Lançamento direto não aparece",
            fazer: "É do Financeiro, do Gerente geral e do Dono. O Gestor, o Vendedor e o Caixa não lançam.",
          },
          {
            quando: "A saída da gaveta é recusada por falta de dinheiro",
            fazer: "A gaveta não fica negativa. Escolha uma conta bancária (que pede confirmação) ou lance a sobra na gaveta antes.",
          },
          {
            quando: "O lançamento direto não aparece no Resultado da Loja",
            fazer: "É de propósito, nesta versão: ele fica gravado com o subcentro, mas fora do Resultado.",
          },
        ]}
      >
        <Figura id="lancamento-direto" />
      </Tarefa>

      <Subtitulo>Antecipar o cartão</Subtitulo>
      <Tarefa
        paraQueServe="Registrar o que a adquirente pagou antes do prazo, e o custo disso."
        passos={[
          <>Em <strong>A receber</strong>, abra a aba <strong>Cartões</strong>. Marque a caixinha de cada parcela que ainda não caiu (todas da mesma conta). Antecipar é de quem gere a loja da parcela ou cuida do dinheiro.</>,
          <>Clique em <strong>Antecipar</strong>. Confira a <strong>Data da operação</strong> e digite o <strong>Líquido recebido</strong>: o que a adquirente de fato pagou. A tela mostra o custo e a porcentagem ao mês.</>,
          <>Clique em <strong>Registrar antecipação</strong>. As parcelas passam a valer na data da operação, e o custo vira uma despesa chamada Antecipação de recebíveis, que aparece no resultado, fora da margem.</>,
          <>Em <strong>Antecipações</strong>, na mesma aba, ficam as operações feitas. Para voltar atrás, clique em <strong>Desfazer</strong>: as parcelas voltam à data prevista e o custo é cancelado. Operação já conferida com o extrato não se desfaz, e a antecipação automática se desfaz cancelando a venda.</>,
        ]}
      >
        <Chamada tipo="saiba">
          <p>
            O <Link className="underline" href={`${B}/caixa`}>Caixa</Link> mostra as parcelas do cartão só para leitura. Antecipar e conferir são em A receber › Cartões.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="recebido-com-taxa">Recebido com taxa</Subtitulo>
      <Tarefa
        paraQueServe="Registrar de uma vez a venda no cartão que a maquininha antecipou e pagou com as parcelas juntas, com a taxa da antecipação que ela descontou."
        passos={[
          <>Em <strong>A receber</strong>, aba <strong>Cartões</strong>, clique em <strong>Recebido com taxa</strong> na célula da venda, em qualquer parcela ainda aberta dela. O botão aparece em toda parcela da venda ainda não conferida e não antecipada, inclusive a que já caiu e espera conferência. Use quando a maquininha antecipou e pagou as parcelas da venda juntas.</>,
          <>O painel mostra a <strong>Venda nº</strong>, todas as parcelas abertas dela (mesmo que a lista esteja filtrada) e o total líquido. Confira a <strong>Data do recebimento</strong> e digite a <strong>Taxa da antecipação (R$)</strong>: o que a maquininha descontou. Sem taxa, digite 0.</>,
          <>Veja a prévia <strong>Fica recebido</strong>: o líquido das parcelas menos a taxa. Clique em <strong>Registrar recebimento</strong>. As parcelas ficam conferidas pela antecipação, o dinheiro entra na conta e a taxa vira a despesa <strong>Taxa de antecipação</strong>, que aparece no resultado, na linha da antecipação.</>,
          <>Para voltar atrás, use o <strong>Desfazer</strong> da operação em <strong>Antecipações</strong>: as parcelas voltam a abertas e a despesa é cancelada.</>,
        ]}
        problemas={[
          {
            quando: "“A taxa não pode ser igual ou maior que o líquido das parcelas”",
            fazer: "Confira o valor digitado: a taxa é só o que a maquininha descontou, não o total recebido.",
          },
          {
            quando: "“As parcelas desta venda caem em contas diferentes”",
            fazer: "Antecipe pela lista do A receber, marcando as parcelas de cada conta.",
          },
        ]}
      />

      <Subtitulo>Conferir o cartão</Subtitulo>
      <Tarefa
        paraQueServe="Dizer quanto do cartão caiu de fato na conta, para o saldo, o custo do cartão e o resultado baterem com o extrato da adquirente."
        passos={[
          <>Em <strong>A receber</strong>, aba <strong>Cartões</strong>, veja o estado de cada parcela: <strong>Prevista</strong> (ainda não caiu), <strong>A conferir</strong> (caiu ou cai hoje), <strong>Atrasada</strong> (passou um dia útil depois da data e ninguém conferiu) e <strong>Conferida</strong>. O saldo já conta a parcela na data; a conferência só corrige a diferença.</>,
          <>Para conferir tudo o que caiu num dia, clique em <strong>Conferir o dia</strong> na data, adquirente e conta. O painel soma o previsto e já vem preenchido com ele: digite o total que o extrato mostra e clique em <strong>Conferir</strong>. Com a tela numa loja só, confere só as parcelas daquela loja.</>,
          <>Para conferir uma parcela só, clique em <strong>Conferir</strong> na linha e digite o valor que caiu.</>,
          <>Se a diferença passar de 10% do previsto, o painel pergunta antes: confira o valor e clique em <strong>Confirmar e conferir</strong>.</>,
          <>A diferença vira a linha <strong>Ajuste da conferência do cartão</strong> no extrato da conta, já conferida com o banco. No resultado ela entra em <strong>Ajustes da conferência</strong>, no custo do cartão.</>,
          <>Se conferiu errado, clique em <strong>Desfazer</strong> na parcela e diga o motivo. A conferida fica à vista por 7 dias depois da data.</>,
        ]}
        problemas={[
          {
            quando: "O Gestor da loja não vê o botão Conferir",
            fazer: "É de propósito. Conferem o Dono, o Gerente geral e o Financeiro. O Gestor vê o estado das parcelas no Caixa.",
          },
          {
            quando: "“Esta parcela foi conferida pela antecipação”, ao tentar desfazer",
            fazer: "A parcela antecipada nasce conferida. Para voltar atrás, desfaça a antecipação em A receber › Cartões.",
          },
          {
            quando: "Parcelas antigas já aparecem como conferidas",
            fazer: "Quando a conferência chegou, as parcelas com data de mais de 7 dias antes foram conferidas pelo valor previsto, sem ajuste. As dos últimos 7 dias ficaram para conferir.",
          },
        ]}
      />

      <Subtitulo id="aprovacoes">Aprovações</Subtitulo>
      <Tarefa
        paraQueServe="Deixar o Dono ou o Gerente geral decidir os pagamentos grandes, antes de o dinheiro sair."
        passos={[
          <>O Dono ou o Gerente geral define o <strong>Teto sem aprovação (R$)</strong> em <strong>Configurações</strong>, na seção <strong>Alçada de pagamento</strong>. Sem teto, todo pagamento sai direto.</>,
          <>Quem não é Dono nem Gerente geral e paga acima do teto não paga: o aviso diz que o pagamento <strong>ficou esperando aprovação</strong>, e as contas continuam em A pagar.</>,
          <>O Dono ou o Gerente geral abre <strong>Financeiro</strong> e <strong>Aprovações</strong> (o cartão <strong>Esperando aprovação</strong>, em Hoje, leva para lá). A aba <strong>Esperando</strong> mostra, em cada pedido, as contas, quem pediu e de onde sai o dinheiro.</>,
          <>Embaixo de cada conta do pedido, a linha mostra o que quem pediu digitou: o <strong>Pagamento parcial</strong> (quanto de quanto), o <strong>Dinheiro a pagar</strong>, o <strong>Desconto</strong> com o motivo e os <strong>Encargos</strong> (juros, multa e outros). Aprovar paga exatamente esses valores; se o aberto da conta mudou desde o pedido, a aprovação recusa e nada é gravado. O pedido que quita uma conta com juros e multa calculados pelo sistema, sem nenhum dos dois digitado, é pago com os juros do dia da aprovação, para a conta não ficar com resto: a tela mostra o valor de hoje.</>,
          <>Clique em <strong>Aprovar</strong> e confirme em <strong>Aprovar e pagar</strong>: o pagamento sai naquele momento, com o saldo conferido de novo. Ou clique em <strong>Recusar</strong> e escreva o <strong>Motivo</strong>.</>,
          <>Em <strong>Decididos</strong> ficam os pedidos aprovados e recusados, com quem decidiu e o motivo, e os marcados como <strong>Vencido</strong>, com o motivo.</>,
          <>Se o caixa do pedido fecha antes da aprovação, o pedido é cancelado e a conta volta ao A pagar: peça de novo no turno seguinte.</>,
        ]}
        problemas={[
          {
            quando: "“Aprovar” falha com saldo insuficiente",
            fazer: "A falha fica escrita no pedido, que continua esperando. Ponha dinheiro no lugar de onde o pagamento sai (conta, gaveta ou gerência) e aprove de novo, ou recuse.",
          },
          {
            quando: "O Financeiro não vê os botões Aprovar e Recusar",
            fazer: "É de propósito. Quem pede não decide: só o Dono e o Gerente geral aprovam ou recusam.",
          },
        ]}
      >
        <Figura id="financeiro-aprovacoes" />
      </Tarefa>

      <Subtitulo id="encontro-de-contas">Encontro de contas</Subtitulo>
      <Tarefa
        paraQueServe="Compensar, sem dinheiro, o que um cliente deve com o que a empresa deve a ele como fornecedor (o mesmo CPF ou CNPJ). É do Dono e do Financeiro. Entre duas empresas do grupo, veja Caixa, Entre empresas."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Encontro de contas</strong>. Se a conta tem mais de uma empresa, escolha a <strong>Empresa</strong>: o encontro vale dentro de uma empresa só. Com uma empresa, o seletor não aparece.</>,
          <>A lista mostra quem é cliente e fornecedor ao mesmo tempo (o sistema casa pelo CPF ou CNPJ, escrito com ou sem pontos) e tem título em aberto dos dois lados. Clique em <strong>Fazer o encontro</strong> na linha dele.</>,
          <>Dois quadros se abrem: <strong>Títulos a receber</strong> (vendas no fiado, parcelas de acordo e contas a receber do cliente) e <strong>Títulos a pagar</strong> (contas avulsas, compras e fretes do fornecedor). Marque os títulos que entram no encontro. Um frete só aparece depois de você informar a transportadora, em <strong>A pagar</strong>, no botão <strong>Informar transportadora</strong> da linha do frete.</>,
          <>O campo <strong>Valor do encontro</strong> já vem com o menor dos dois totais marcados, e o sistema reparte o valor pelo vencimento mais antigo primeiro. A coluna <strong>Parte</strong> mostra quanto de cada título entra, e você pode ajustar qualquer uma. Embaixo, a tela soma os dois lados e mostra a <strong>Diferença</strong> enquanto não batem.</>,
          <>Com os dois lados somando o mesmo valor, o botão <strong>Conferir e confirmar o encontro</strong> liga. Ele abre o resumo: os títulos de cada lado, com a parte de cada um, e o total. Em <strong>Data do encontro</strong>, deixe hoje ou escolha um dia que já passou. Em <strong>Termo ou referência</strong>, digite o número do termo assinado, se houver. Clique em <strong>Confirmar</strong>.</>,
          <>O encontro ganha um <strong>número</strong> (como 000001) e aparece em <strong>Encontros feitos</strong>. Nenhum dinheiro se move: o caixa e as contas ficam como estavam. Em <strong>A receber</strong>, na aba <strong>Recebidas</strong>, e em <strong>A pagar</strong>, na aba <strong>Pagas</strong>, a baixa diz <strong>Encontro de contas nº 000001</strong>, e fica fora dos totais de dinheiro recebido e pago.</>,
          <>Para desfazer, clique em <strong>Estornar</strong> na linha do encontro e escreva o <strong>Motivo</strong>. O encontro inteiro é estornado: todas as baixas dos dois lados reabrem. Não existe estorno de um título só.</>,
        ]}
        problemas={[
          {
            quando: "“O título ... mudou desde que você abriu o encontro”, embaixo de um dos lados do resumo",
            fazer: "Alguém recebeu, pagou ou cancelou aquele título depois que você abriu a tela, ou ele foi para aprovação. Nada foi gravado. Feche o resumo, abra o encontro de novo e escolha os títulos que ainda estão em aberto.",
          },
          {
            quando: "“Este título está no encontro de contas nº ...: estorne o encontro antes.”",
            fazer: "A venda, a compra ou a conta tem baixa de um encontro e não pode ser cancelada assim. Estorne o encontro em Financeiro, Encontro de contas, e cancele depois.",
          },
          {
            quando: "“Esta baixa é do encontro de contas nº ...: estorne o encontro inteiro.”",
            fazer: "A baixa de um encontro não se estorna sozinha, nem pelo detalhe da conta. O estorno é do encontro, na tela Encontro de contas.",
          },
          {
            quando: "O cliente e o fornecedor não aparecem como par",
            fazer: "Os dois precisam ter o mesmo CPF ou CNPJ no cadastro, e título em aberto dos dois lados, nas lojas da empresa escolhida. Conta em aprovação, lançamento direto e título entre empresas ficam de fora.",
          },
          {
            quando: "O botão Conferir e confirmar o encontro está desligado",
            fazer: "Os dois lados precisam somar o mesmo valor, maior que zero, e nenhuma parte passa do que falta no título. A tela diz a diferença: ajuste as partes até ela sumir.",
          },
        ]}
      >
        <Figura id="encontro-de-contas-titulos" />
        <Figura id="encontro-de-contas-resumo" />
        <p className="text-texto">
          O cliente deu uma máquina como parte do pagamento? Siga o passo a passo em{" "}
          <Link className="underline" href={`${B}/maquinas-usadas#troca`}>Gestão de Máquinas</Link>.
        </p>
        <Chamada tipo="saiba">
          <p>
            O encontro não é pagamento nem recebimento: não entra no caixa, no fluxo realizado nem na DRE. Ele só baixa o
            principal dos títulos, e por isso não aceita juros, multa nem desconto. O termo assinado fica fora do sistema por
            enquanto: o campo <strong>Termo ou referência</strong> guarda só o número.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="juros-e-multa">Juros e multa</Subtitulo>
      <Tarefa
        paraQueServe="Cobrar sozinho juros e multa de quem paga um título vencido, e calcular os que a empresa paga em atraso. Vem desligado: só vale depois que o Dono ou o Financeiro liga."
        passos={[
          <>O Dono ou o Financeiro abre <strong>Configurações</strong> e desce até a seção <strong>Juros e multa</strong>. Cada empresa tem dois blocos: <strong>Ao receber</strong> (fiado, parcela de acordo e conta a receber) e <strong>Ao pagar</strong> (conta avulsa, compra e frete). Enquanto ninguém ligar, o bloco diz <strong>Desligado. A definir com a Agromax.</strong> e nenhuma tela muda.</>,
          <>Clique em <strong>Mudar</strong> no bloco, marque <strong>Ligado</strong> e preencha os três campos. <strong>Multa (%)</strong> é cobrada uma vez sobre o valor que está sendo pago. <strong>Juros (% ao mês)</strong> são juros simples, contados por dia de atraso (mês de 30 dias). <strong>Carência (dias)</strong> é a tolerância: até esse atraso não se cobra nada, e passou dela os juros contam desde o vencimento. Digite com vírgula, como 2 ou 1,5.</>,
          <>Com a regra ligada, ao receber ou pagar um título vencido o painel já vem com <strong>Juros</strong> e <strong>Multa</strong> preenchidos, e logo abaixo a linha <strong>Calculado</strong>, que diz o valor, os dias de atraso e de onde vem a regra (empresa, cliente, fornecedor ou título). O valor sugerido já inclui os dois. Receber ou pagar só uma parte cobra encargo só sobre essa parte: o resto cobra depois, no dia em que for pago.</>,
          <>Só a gestão (gestor da loja, financeiro, gerente geral e dono) pode cobrar menos que o calculado. Quem muda <strong>Juros</strong> ou <strong>Multa</strong> para baixo vê o campo <strong>Motivo para cobrar menos</strong>, obrigatório, e o Histórico guarda o que era o calculado, o que foi cobrado e o motivo. Caixa e vendedor veem os dois campos travados no calculado.</>,
          <>Para um cliente, um fornecedor ou um título específico, abra a ficha dele (ou o detalhe do lançamento) e use <strong>Mudar juros e multa</strong>, na seção <strong>Juros e multa</strong>. São três escolhas: <strong>Segue a empresa</strong>, <strong>Isento</strong> (nunca cobra) e <strong>Regra própria</strong> (multa, juros e carência só dali). Só o Dono e o Financeiro mudam.</>,
          <>Pagamento grande que ficou esperando aprovação calcula juros e multa no dia em que o Dono ou o Gerente geral aprova. Ao aprovar, se saiu mais do que o total do pedido, o aviso diz quanto foi de juros e quanto foi de multa.</>,
        ]}
        problemas={[
          {
            quando: "O painel não mostra Juros preenchido nem a linha Calculado",
            fazer: "A regra da empresa está desligada, o título ainda não venceu ou está na carência, ou o cliente ou fornecedor está como Isento. Entram só fiado de venda, parcela de acordo, conta a receber avulsa e, ao pagar, conta avulsa, de compra ou de frete.",
          },
          {
            quando: "“Só a gestão (gestor da loja, financeiro, gerente geral ou dono) pode cobrar menos juros ou multa que o calculado.”",
            fazer: "Quem está logado não é da gestão. Deixe os campos no calculado, ou peça a alguém da gestão para fazer a baixa.",
          },
          {
            quando: "“A regra da empresa não se remove: desligue-a.”",
            fazer: "A regra da empresa fica sempre cadastrada. Para parar de cobrar, abra Mudar e desmarque Ligado. As exceções de cliente, fornecedor e título voltam a seguir a empresa pela escolha Segue a empresa.",
          },
        ]}
      >
        <Figura id="juros-e-multa-configuracoes" />
        <Figura id="juros-e-multa-receber" />
        <Chamada tipo="saiba">
          <p>
            O encontro de contas e o dinheiro entre empresas do grupo nunca cobram juros nem multa: eles só baixam o principal.
            O que já foi recebido ou pago não muda quando a regra muda: cada baixa guarda o que foi calculado no dia dela.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="fechamento-do-mes">Fechamento do mês</Subtitulo>
      <Tarefa
        paraQueServe="Travar o financeiro de um mês que já terminou, empresa por empresa, para ninguém mexer no dinheiro dele sem querer. É só do Dono e do Financeiro."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Fechamentos</strong>. Se a conta tem mais de uma empresa, escolha a empresa no campo <strong>Empresa</strong>. A lista mostra os últimos meses, e cada um diz se o financeiro está <strong>Aberto</strong> ou <strong>Fechado</strong> (em que dia e por quem).</>,
          <>No mês que terminou, toque em <strong>Fechar o financeiro</strong>. O painel mostra a prévia: o resumo traz cada conta, cada gaveta e o dinheiro com a gerência de cada loja da empresa, com o saldo no início do mês, as entradas, as saídas e o saldo no fim, e abaixo as <strong>Pendências</strong> (movimentos sem conciliar, diferença do último saldo informado, cheques não compensados e cartão a creditar).</>,
          <>As pendências avisam, mas não impedem. Confira, e toque em <strong>Fechar o mês</strong>. O retrato fica guardado. Só se fecha um mês que já terminou, e cada empresa fecha o seu: fechar novembro de uma empresa não trava a outra.</>,
          <>Com o mês fechado, qualquer baixa, pagamento, estorno, transferência ou lançamento de dinheiro com data dentro dele é recusado, com a frase embaixo do campo da data. Use uma data de um mês aberto. Receber ou pagar hoje um título que venceu no mês fechado funciona: vale a data da baixa, não a do vencimento.</>,
          <>Para voltar a mexer, toque em <strong>Reabrir</strong> no mês e escreva o <strong>Motivo</strong>, obrigatório. O motivo fica no Histórico, e em <strong>Histórico</strong>, na linha do mês, aparecem o fechamento e a reabertura. Fechar de novo grava um retrato novo.</>,
          <>Para travar o <strong>Resultado</strong> do mês (as vendas, a margem, as despesas fixas e as perdas), toque em <strong>Fechar o resultado</strong> no mesmo mês. A prévia mostra o resumo de cada loja da empresa e as <strong>Pendências</strong> (despesas ainda sem subcentro, despesas fixas não pagas, itens com custo estimado e perdas sem custo). Elas avisam, mas não impedem. Toque em <strong>Fechar o resultado</strong> para confirmar. O resultado e o financeiro se fecham separados: um não depende do outro.</>,
          <>Com o resultado fechado, em <strong>Estatísticas</strong>, aba <strong>Resultado</strong>, o mês mostra o aviso <strong>O resultado de novembro de 2026 está fechado</strong>, com o dia do retrato e quem fechou: os números não mudam mais. Vender, cancelar ou editar uma venda com data desse mês, entre outras escritas que mudariam o Resultado, é recusado com a frase embaixo do campo da data. A lista de produtos e a de vendas com margem negativa continuam calculadas na hora, e a tela avisa.</>,
          <>Para voltar a calcular, toque em <strong>Reabrir o resultado</strong> e escreva o <strong>Motivo</strong>. O aviso some e o Resultado do mês volta a ser calculado com o que há agora.</>,
          <>O Dono decide quem fecha e reabre. Em <strong>Equipe</strong>, cada Financeiro tem quatro caixas (<strong>Fechar o financeiro</strong>, <strong>Reabrir o financeiro</strong>, <strong>Fechar o resultado</strong> e <strong>Reabrir o resultado</strong>), todas marcadas de início. Desmarcar tira a permissão na hora. O Dono sempre pode, e os outros papéis nunca.</>,
        ]}
        problemas={[
          {
            quando: "“Só se fecha um mês que já terminou. Escolha um mês anterior ao atual.”",
            fazer: "O mês de hoje ainda está correndo. Feche depois de ele terminar.",
          },
          {
            quando: "“O financeiro de novembro de 2026 da empresa … está fechado. Use uma data de um mês aberto ou peça para reabrir o mês.”",
            fazer: "A data escolhida cai num mês fechado. Troque por uma data de um mês aberto, ou peça ao Dono ou ao Financeiro com permissão para reabrir o mês.",
          },
          {
            quando: "“O resultado de novembro de 2026 da empresa … está fechado. Use uma data de um mês aberto ou peça para reabrir o mês.”",
            fazer: "A venda ou o lançamento tem data num mês com o resultado fechado. Use uma data de um mês aberto, ou peça ao Dono ou ao Financeiro com permissão para reabrir o resultado.",
          },
          {
            quando: "O botão Fechar ou Reabrir não aparece",
            fazer: "Quem está logado não tem a permissão. Peça ao Dono para marcar a caixa correspondente na Equipe.",
          },
        ]}
      >
        <Figura id="fechamento-lista" />
        <Figura id="fechamento-previa" />
        <Figura id="fechamento-resultado" />
        <Chamada tipo="saiba">
          <p>
            O estorno de uma baixa de mês fechado passa e grava na data do estorno: a baixa original não muda. O fechamento
            do resultado grava o retrato do quadro: se um número do mês mudar por fora (um custo corrigido, por exemplo), o
            Resultado fechado continua com o do retrato até alguém reabrir.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="conferir-com-o-banco">Conferir o extrato com o banco</Subtitulo>
      <Tarefa
        paraQueServe="Marcar, linha por linha, o que já foi conferido com o extrato do banco, e ver o que ainda falta."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Caixa</strong>, na aba <strong>Contas</strong>, e ache <strong>Saldo de cada lugar</strong>. Essa aba só aparece para quem cuida do dinheiro. Se tiver mais de uma loja, use o seletor <strong>Filtrar por loja</strong>, no alto da tela.</>,
          <>Na linha de uma conta bancária, clique em <strong>Ver extrato</strong>. O extrato abre em página própria, focada na conta, e <strong>Voltar ao Caixa</strong> traz de volta à lista. Ele mostra as entradas e saídas do período, com o saldo de abertura e o de fechamento. Cada linha diz a <strong>Descrição</strong> e, depois do ponto, o <strong>fornecedor ou o cliente</strong>. As contas têm a coluna <strong>Conferência</strong>.</>,
          <>Confira a linha com o extrato do banco e clique em <strong>Conferir com o banco</strong>. A linha passa a mostrar <strong>Conferido em</strong> com o dia.</>,
          <>Se conferiu por engano, clique em <strong>Desfazer a conferência</strong>.</>,
          <>Quando um pagamento ou um recebimento é estornado, o extrato mostra uma linha <strong>Estorno de baixa</strong>, com o motivo, na data do estorno. O lançamento original continua lá. Cheque devolvido e boleto mandado para o fiado também entram como estorno. Se uma saída deixou a conta bancária negativa, o saldo do extrato mostra o valor negativo, e a conta volta ao normal quando o dinheiro entra.</>,
          <>O total <strong>A conferir no período</strong> mostra quanto e em quantas linhas ainda falta conferir. Marque <strong>Não conferidas</strong> para esconder as conferidas.</>,
          <>Em <strong>Hoje</strong>, o cartão <strong>A conferir com o banco</strong> avisa quando há linha da conta sem conferir nos últimos 30 dias e leva direto para elas.</>,
        ]}
        problemas={[
          {
            quando: "O extrato recusa o período",
            fazer: "O extrato vai até 92 dias. Escolha datas mais próximas.",
          },
          {
            quando: "Gaveta e gerência não têm a coluna Conferência",
            fazer: "É de propósito. A conferência é feita com o extrato do banco, e gaveta não tem extrato de banco.",
          },
        ]}
      >
        <Figura id="financeiro-extrato" />
      </Tarefa>

      <Subtitulo id="conferir-em-lote">Conferir várias linhas de uma vez e filtrar pela conferência</Subtitulo>
      <Tarefa
        paraQueServe="Marcar de uma vez as linhas do extrato que você já conferiu, e achar depois como cada uma foi conferida."
        passos={[
          <>No extrato de uma conta bancária, marque a caixinha da coluna <strong>Lote</strong> em cada linha que você conferiu. Cada lote vai até 200 linhas. A parcela de cartão não tem caixinha: ela se confere pela conferência de cartão.</>,
          <>Clique em <strong>Marcar como conferidas</strong>. O aviso diz quantas linhas foram conferidas e as caixinhas voltam vazias, prontas para o próximo lote. O que você confere aqui fica como <strong>Conferido à mão</strong>.</>,
          <>Para desfazer, marque as linhas e clique em <strong>Desfazer a conferência das marcadas</strong>.</>,
          <>Use os filtros do extrato para ver só um grupo: <strong>Não conferidas</strong>, <strong>Conferido à mão</strong> e <strong>Conferido pelo OFX</strong>. Com o filtro ligado, o saldo de abertura, o de fechamento e o <strong>A conferir no período</strong> continuam sendo os do extrato inteiro, e a tela avisa isso.</>,
        ]}
        problemas={[
          {
            quando: "O lote é recusado",
            fazer: "Uma das linhas marcadas já estava conferida (ou, ao desfazer, ainda não estava). O lote inteiro é recusado e nada muda: desmarque a linha e envie de novo.",
          },
          {
            quando: "A linha Conferido pelo OFX não se desfaz pelo lote",
            fazer: "Essa conferência é do par feito na conciliação. Para desfazê-la, use Desfazer na aba Casadas da conciliação.",
          },
        ]}
      />

      <Subtitulo id="conciliar-extrato-ofx">Conciliar com o extrato OFX do banco</Subtitulo>
      <Tarefa
        paraQueServe="Importar o extrato que o banco fornece e ligar cada linha dele ao que o Tibé já lançou, sem digitar nada de novo."
        passos={[
          <>No <strong>Caixa</strong>, na aba <strong>Contas</strong>, na linha da conta bancária em <strong>Contas bancárias</strong>, clique em <strong>Conciliar</strong>. Também dá para abrir pelo botão <strong>Conciliar com o extrato do banco</strong>, no extrato da conta. Só o Financeiro, o Gerente geral e o Dono veem essa tela.</>,
          <>Clique em <strong>Importar extrato (OFX)</strong>, escolha o arquivo <strong>.ofx</strong> baixado no internet banking (até 2 MB) e clique em <strong>Importar</strong>. O quadro verde diz quantas linhas são novas, quantas já tinham sido importadas e o saldo que o banco informou. O Tibé guarda só as linhas, nunca o arquivo, e não cria lançamento nenhum. Extrato de mês fechado entra sem gravar o saldo.</>,
          <>Em <strong>Linhas do banco: abertas</strong>, cada linha mostra ao lado o que o Tibé sugere: um movimento (ou parcela de cartão) com o mesmo valor, até 3 dias de distância. A marca <strong>Forte</strong> aparece quando há um candidato só e nenhuma outra linha disputa o mesmo movimento. Valor diferente, nem por um centavo, nunca é sugerido.</>,
          <>Para aceitar um par, clique em <strong>Confirmar</strong> no candidato. Para aceitar todos os pares fortes que estão na tela, clique em <strong>Confirmar as fortes</strong>: o número entre parênteses é quantos serão confirmados, e o período escolhido acima limita a lista. O movimento do Tibé fica como <strong>Conferido pelo OFX</strong>.</>,
          <>Linha do banco que o Tibé não tem (uma tarifa, por exemplo): clique em <strong>Ignorar</strong>, escreva o motivo e confirme. Ela sai das abertas e fica na aba <strong>Ignoradas</strong>, com o motivo.</>,
          <>Errou? Abra a aba <strong>Casadas</strong> (ou <strong>Ignoradas</strong>) e clique em <strong>Desfazer</strong>: a linha volta para as abertas. Se o movimento tinha sido conferido à mão, ele continua conferido; só a conferência que veio do OFX sai.</>,
          <>Em <strong>No Tibé sem par no banco</strong> ficam os movimentos do período ainda não conferidos e sem linha do banco por perto: lançamento com erro, PIX que não caiu ou extrato ainda não importado.</>,
          <>Em <strong>Saldo informado do banco</strong>, o Tibé mostra o saldo que o banco disse numa data (o OFX traz o do fim do arquivo) ao lado do saldo dele no fim do mesmo dia, com a diferença em vermelho ou <strong>Bateu</strong>. Para lançar um saldo à mão, clique em <strong>Informar saldo do banco</strong>. A diferença só aparece: nada é ajustado sozinho.</>,
        ]}
        problemas={[
          {
            quando: "“Este arquivo já foi importado nesta conta”",
            fazer: "É de propósito: o mesmo arquivo não entra duas vezes. Para continuar, baixe um período novo no banco; as linhas repetidas entre os dois arquivos são contadas como repetidas e não duplicam.",
          },
          {
            quando: "“Este arquivo é de outra conta bancária”",
            fazer: "A primeira importação grava o número da conta do banco, e os arquivos seguintes precisam bater com ele. Confira se baixou o extrato da conta certa.",
          },
          {
            quando: "O arquivo é recusado por valor ou data inválidos",
            fazer: "O Tibé importa o arquivo inteiro ou nada. A mensagem diz qual transação travou: baixe o arquivo de novo no banco.",
          },
          {
            quando: "Os acentos aparecem trocados ou o Tibé diz que não conseguiu ler os acentos",
            fazer: "Baixe o OFX de novo no banco, ou abra o arquivo e salve como UTF-8.",
          },
          {
            quando: "A linha do banco não tem sugestão",
            fazer: "Nenhum movimento ainda não conferido tem o mesmo valor e a data próxima. Veja se o lançamento existe, se já está conferido ou se foi feito com valor diferente.",
          },
        ]}
      >
        <Figura id="conciliacao-banco" />
      </Tarefa>

      <Subtitulo id="empresa">Escolher a empresa</Subtitulo>
      <Tarefa
        paraQueServe="Ver o dinheiro de uma empresa do grupo de cada vez, sem misturar com a outra."
        passos={[
          <>Abra <strong>Financeiro</strong> e <strong>Hoje</strong> (ou <strong>Caixa</strong>, que mostra o campo acima das abas). Se a sua conta tem mais de uma empresa, aparece o campo <strong>Empresa</strong>, com <strong>Todas as empresas</strong> como padrão. Com uma empresa só, o campo não aparece.</>,
          <>Escolha a empresa. Cada lugar de dinheiro pertence a uma empresa, pela loja ou pela conta bancária. Em <strong>Hoje</strong>, os cartões passam a somar só as lojas e as contas dela. No <strong>Caixa</strong>, o recorte vale para tudo: os saldos de cada lugar, o extrato, as <strong>Disponibilidades</strong>, as gavetas, as contas, o cartão, os cheques, os boletos, as entregas, os movimentos e as transferências do período.</>,
          <>A soma das empresas dá o mesmo número de <strong>Todas as empresas</strong>. No cartão <strong>Posição de caixa</strong> do Hoje, o link <strong>Ver as posições e o extrato</strong> abre o Caixa já na empresa escolhida.</>,
        ]}
        problemas={[
          {
            quando: "Escolhi a empresa e a loja do topo sumiu do Hoje",
            fazer: "Se a loja do topo é de outra empresa, o Hoje mostra a empresa inteira e avisa. Troque a loja no topo para filtrar de novo.",
          },
          {
            quando: "Na lista de destinos do formulário Transferir dinheiro aparecem contas de outra empresa",
            fazer: "É de propósito: a lista de destinos mostra todas as contas. O restante do Caixa segue a empresa escolhida.",
          },
        ]}
      />

      <Subtitulo id="extrato-de-varios-lugares">Extrato de vários lugares, com planilha e impressão</Subtitulo>
      <Tarefa
        paraQueServe="Ver num extrato só o dinheiro de duas ou mais contas, gavetas ou gerências, com o saldo do conjunto."
        passos={[
          <>Em <strong>Caixa</strong>, na aba <strong>Contas</strong>, na seção <strong>Saldo de cada lugar</strong>, abra <strong>Juntar vários lugares num extrato só</strong>. Marque de 2 a 10 lugares e clique em <strong>Ver o extrato junto</strong>. Com um lugar só marcado, abre o extrato simples, com a conferência com o banco.</>,
          <>O extrato mostra o <strong>Saldo de abertura</strong>, as <strong>Entradas externas</strong>, as <strong>Saídas externas</strong>, as <strong>Transferências internas</strong> e o <strong>Saldo de fechamento</strong>. As linhas vêm juntas, por data, com a coluna <strong>Lugar</strong>, a <strong>Contraparte</strong> (o cliente ou o fornecedor) e o <strong>Saldo</strong> do conjunto, linha a linha.</>,
          <>A transferência entre dois lugares do próprio extrato aparece nas duas pontas, com o selo <strong>Interna</strong>, e fica fora das entradas e das saídas: o dinheiro só mudou de lugar, e o saldo do conjunto não muda. A transferência para um lugar que não está no extrato conta como entrada ou saída.</>,
          <>Quando o saldo corrido fica abaixo de zero, a linha vem em vermelho, com o selo <strong>Negativo</strong>.</>,
          <>Clique em <strong>Baixar planilha</strong> para salvar o extrato em CSV (abre no Excel, com vírgula decimal). Clique em <strong>Imprimir ou salvar em PDF</strong> para abrir a folha A4 em outra aba, e depois em <strong>Imprimir</strong>: escolha a impressora ou <strong>Salvar como PDF</strong>. Os dois botões valem também para o extrato de um lugar só.</>,
        ]}
        problemas={[
          {
            quando: "O extrato recusa mais de 10 lugares",
            fazer: "Desmarque alguns. O limite é de 10 lugares num extrato só, e o período vai até 92 dias.",
          },
          {
            quando: "O mesmo extrato mostra um lugar de outra empresa",
            fazer: "Com uma empresa escolhida em Empresa, só os lugares dela aparecem para marcar.",
          },
        ]}
      />

      <Subtitulo id="tarifa-e-estorno">Transferir com tarifa e estornar a transferência</Subtitulo>
      <Tarefa
        paraQueServe="Lançar a tarifa do banco junto com a transferência e desfazer uma transferência feita por engano."
        passos={[
          <>Em <strong>Caixa</strong>, na aba <strong>Transferências</strong>, clique em <strong>Transferir dinheiro</strong>. Escolha <strong>De</strong>, <strong>Para</strong> e o <strong>Valor (R$)</strong>. Quando a origem é uma conta bancária, aparecem <strong>Tarifa do banco (R$)</strong> e <strong>Comprovante</strong> (o número do comprovante do banco, só texto: o Tibé não guarda arquivo).</>,
          <>Com tarifa, ela sai da mesma conta e vira uma despesa paga, em <strong>Tarifas bancárias</strong>, na empresa da conta. A despesa precisa de uma loja: se a empresa da conta tem mais de uma, escolha em <strong>Loja da tarifa</strong>; com uma só, o Tibé usa ela. No extrato da conta, a tarifa aparece como <strong>Conta paga</strong>. O aviso de saldo negativo olha o valor mais a tarifa.</>,
          <>Mais embaixo, em <strong>Transferências do período</strong>, cada transferência mostra de onde para onde, o valor, a tarifa, o comprovante e a situação. O período é o mesmo do extrato.</>,
          <>Para desfazer, clique em <strong>Estornar</strong> na linha, digite o <strong>Motivo</strong> (obrigatório) e confirme. O dinheiro volta ao lugar de onde saiu, e a tarifa é estornada uma vez só. O lançamento original continua no histórico, agora com o selo <strong>Estornada</strong>, a data e o motivo. Sair de conta bancária é do Dono e do Gerente geral; as demais transferências, do Gestor da loja para cima.</>,
          <>O dinheiro precisa estar no destino para voltar. Se o destino é uma <strong>conta bancária</strong> sem saldo, o painel avisa: “Saldo atual R$ X. Depois deste estorno: R$ Y.” Para estornar mesmo assim, clique em <strong>Confirmar mesmo assim</strong>: a conta fica negativa. Se o destino é uma <strong>gerência</strong> (ou gaveta) sem dinheiro, o Tibé recusa e não grava nada: ela nunca fica negativa.</>,
        ]}
        problemas={[
          {
            quando: "O botão Estornar não aparece na transferência",
            fazer: "Ou ela já foi estornada (a segunda vez é recusada), ou o seu papel não alcança a origem. Peça ao Dono ou ao Gerente geral.",
          },
          {
            quando: "O estorno é recusado por falta de dinheiro na gerência",
            fazer: "A gerência de destino já gastou o valor. Devolva o dinheiro a ela (outra transferência ou um reforço) e estorne de novo.",
          },
        ]}
      />

      <Subtitulo id="limite-bancario">Limite do banco e disponibilidades</Subtitulo>
      <Tarefa
        paraQueServe="Registrar o cheque especial de cada conta e ver, por empresa, quanto cada lugar tem e quanto ainda pode usar."
        passos={[
          <>Em <strong>Caixa</strong>, na aba <strong>Contas</strong>, na seção <strong>Limites bancários</strong> (do Dono e do Gerente geral), clique em <strong>Novo limite</strong> na conta. Digite o <strong>Valor do limite (R$)</strong>, <strong>Começa em</strong>, e, se quiser, <strong>Termina em</strong>, <strong>Taxa ao mês (%)</strong> (com vírgula, como 8,5) e <strong>Observação</strong>. Dois limites da mesma conta não podem se sobrepor no tempo.</>,
          <>Para mudar, clique em <strong>Editar</strong>. Para acabar com o limite vigente, clique em <strong>Encerrar o limite</strong> e escolha o dia em <strong>Termina em</strong> (sem data, termina hoje). Não existe apagar: o histórico fica.</>,
          <>A seção <strong>Disponibilidades</strong>, no alto da aba <strong>Contas</strong> do Caixa, mostra uma tabela por empresa com <strong>Próprio</strong> (o saldo), <strong>Limite</strong>, <strong>Usado</strong> (o quanto o saldo está abaixo de zero), <strong>Disponível</strong> (próprio mais limite) e a <strong>Situação</strong>.</>,
          <>A situação é <strong>Em dia</strong>, <strong>Usando o limite</strong> (saldo negativo dentro do limite), <strong>Excedido</strong> (negativo além do limite, ou negativo sem limite) ou <strong>Limite vencido</strong> (negativo depois de o limite acabar). Cada empresa tem o subtotal, com os valores positivos e os negativos em somas separadas, e o <strong>Consolidado</strong> traz o aviso: “Soma de empresas diferentes: o dinheiro de uma não está livre para a outra.”</>,
          <>Use <strong>Baixar planilha</strong> e <strong>Imprimir ou salvar em PDF</strong> para levar as disponibilidades ao banco ou à contabilidade.</>,
        ]}
        problemas={[
          {
            quando: "Paguei ou transferi além do saldo e o Tibé deixou",
            fazer: "É assim mesmo: o limite só informa. Ele não bloqueia pagamento nem transferência. O aviso de saldo negativo continua pedindo a confirmação, e a situação vira Usando o limite ou Excedido.",
          },
          {
            quando: "A situação diz Limite vencido",
            fazer: "A conta está negativa e o limite acabou. Cadastre um limite novo, se o banco renovou, ou cubra a conta com um depósito.",
          },
        ]}
      />

      <Chamada tipo="atencao">
        <p>
          As compras à vista lançadas antes de 07/11/2026 não tiraram dinheiro de lugar nenhum: o saldo das gavetas e das
          contas ficou maior do que o real. A partir dessa data, toda compra à vista diz de onde saiu o dinheiro. A
          diferença antiga não se corrige conta por conta: a primeira <strong>conferência de caixa</strong> (ou o{" "}
          <strong>saldo inicial</strong> da conta bancária) absorve o que sobrou. Faça-a logo que puder.
        </p>
      </Chamada>
      <Chamada tipo="saiba">
        <p>
          Quem lança a compra e quem paga podem ser pessoas diferentes. Veja <Link className="underline" href={`${B}/compras`}>Comprar e receber</Link>{" "}
          para lançar, <Link className="underline" href={`${B}/a-pagar#contas`}>A pagar e despesas</Link> para pagar, e{" "}
          <Link className="underline" href={`${B}/caixa`}>Caixa</Link> para as gavetas e as contas. Para o fluxo dos próximos
          dias, veja <Link className="underline" href={`${B}/estatisticas#dinheiro`}>Estatísticas</Link>.
        </p>
      </Chamada>
    </div>
  );
}

/** A pagar e despesas: as três abas da tela A pagar. */
export function ParteDeAPagar() {
  return (
    <div className="space-y-2">
      <p>
        Abra <strong>Financeiro</strong> e <strong>A pagar</strong>. É a tela de quem gere a loja ou cuida do dinheiro: o Gestor,
        o Gerente geral, o Financeiro e o Dono. Ela tem três abas: <strong>Contas</strong>, <strong>Despesas fixas</strong> e{" "}
        <strong>Vendeu, Pagou</strong>. Quem tem mais de uma loja escolhe a loja no botão <strong>Loja</strong>, no alto da
        tela. Quem tem uma loja só não vê esse botão.
      </p>

      <Subtitulo id="contas">Contas: pagar a conta de uma compra</Subtitulo>
      <Tarefa
        paraQueServe="Pagar o fornecedor de uma compra a prazo, ou qualquer outra conta, e tirar o dinheiro do lugar certo."
        passos={[
          <>Na aba <strong>Contas</strong>, quatro cartões somam <strong>Vencida</strong>, <strong>Vence hoje</strong>, <strong>A vencer</strong> e <strong>Pago no período</strong>. Clique num deles para filtrar a lista; o <strong>Pago no período</strong> abre a aba <strong>Pagas</strong>. A lista <strong>Contas a pagar</strong> traz a compra como uma conta, com o nome do fornecedor e a loja.</>,
          <>A coluna <strong>Saldo</strong> mostra o que ainda falta pagar de cada conta, com a situação: <strong>Aberta</strong> (nada foi pago) ou <strong>Parcial</strong> (já foi pago um pedaço: a linha diz “Pago R$ 40,00 de R$ 100,00”). A conta toda paga sai desta lista e fica como <strong>Liquidada</strong> no detalhe dela.</>,
          <>Com <strong>Loja: Todas</strong> no alto da tela, as contas (nas abas <strong>Contas</strong> e <strong>Pagas</strong>) vêm em blocos por loja: cada bloco tem o nome da loja e o subtotal dela, e o <strong>Total geral</strong> fecha a lista. Com uma loja escolhida, a lista fica como antes. O botão <strong>Imprimir</strong> abre, em outra aba, a folha A4 com a mesma lista e os mesmos filtros da tela (período, loja, empresa e subcentro). Com o período <strong>Hoje</strong>, é o relatório do dia.</>,
          <>Marque a conta (ou <strong>Marcar todas</strong>) e clique em <strong>Pagar selecionadas</strong>.</>,
          <>Em <strong>Valor a pagar por conta</strong>, cada conta marcada já vem com o que falta. Para pagar só uma parte, apague e digite o valor menor, com vírgula, como 40,00. O que sobrar continua em aberto, e a conta passa a <strong>Parcial</strong>. O <strong>Total</strong> embaixo soma o que você vai pagar agora.</>,
          <>Para lançar um desconto do fornecedor, ou juros e multa de uma conta paga em atraso, clique em <strong>Dar desconto ou lançar juros e multa</strong>. Os ajustes são de <strong>uma conta</strong>: escolha qual em <strong>Conta que recebe o desconto ou os encargos</strong> e digite <strong>Desconto (R$)</strong>, <strong>Juros (R$)</strong>, <strong>Multa (R$)</strong> ou <strong>Outros acréscimos (R$)</strong>. O valor da conta passa a ser o <strong>dinheiro</strong> que sai: o que falta, mais os encargos, menos o desconto. A linha <strong>Dinheiro: R$ X</strong> mostra o que sai e quanto abate da conta.</>,
          <>O desconto nunca passa do que falta da conta, e o <strong>Motivo do desconto</strong> é obrigatório quando ele quita a conta sem sair dinheiro. O desconto entra no Resultado da loja como <strong>Descontos recebidos</strong>, e os encargos como <strong>Juros e multas pagos</strong>.</>,
          <>Para pagar uma conta com <strong>cheque de cliente</strong> (repasse ao fornecedor), marque <strong>uma só conta</strong> e escolha, em <strong>Pagar com cheques da carteira</strong>, os cheques completos que você vai entregar: a lista mostra valor, número, emitente e bom para. O cheque entregue não passa por caixa nem por conta, e <strong>não pode passar do que falta</strong> da conta (não há troco): se passar, a tela avisa e recusa. Cheque que cobre a conta inteira paga sem escolher de onde sai o dinheiro. Cheque e dinheiro podem se somar: o <strong>Valor a pagar por conta</strong> vira o dinheiro que sai além dos cheques. Com duas ou mais contas marcadas, o cheque não vale.</>,
          <>Se o fornecedor devolver o cheque, clique em <strong>Repassado voltou</strong> no cheque, em <Link className="underline" href={`${B}/caixa#cartao-e-cheques`}>Caixa, aba A receber, Cheques</Link> (filtro <strong>Repassados</strong>): a conta volta a ficar em aberto e o cliente volta a dever, sem dinheiro no meio.</>,
          <>Em <strong>De onde sai o dinheiro</strong>, escolha a conta bancária. O Gestor da loja escolhe também a gaveta ou o dinheiro que está <strong>Com a gerência</strong> da loja dele (a lista mostra quanto há). O Financeiro não, porque esse dinheiro é da loja.</>,
          <>Pagando <strong>Com a gerência</strong>, não precisa de caixa aberto. Só dá para pagar o que a gerência tem: ela nunca fica negativa. Essa opção existe no A pagar; compra à vista continua saindo da gaveta ou da conta.</>,
          <>Se o dinheiro sai de mais de um lugar, clique em <strong>Acrescentar outra saída</strong>, escolha a gaveta, a gerência ou a conta e digite o valor. A primeira origem fica com o que sobrar do total.</>,
          <>Confira a <strong>Data do pagamento</strong> e clique no botão com o total. O saldo da conta cai e a saída entra no extrato como <strong>Conta paga</strong>.</>,
          <>A data do pagamento pode ser até 31 dias à frente, mas só quando o dinheiro sai de conta bancária. A conta já fica paga, e o valor sai do saldo no dia marcado. Na aba <strong>Pagas</strong>, o pagamento aparece com o selo <strong>Agendado</strong> até a data chegar. Pagamento que vai para aprovação não aceita data futura. A conta avulsa que você já lança como paga segue a mesma regra.</>,
          <>Se a conta bancária não tem saldo para o pagamento, o painel avisa antes de pagar: “Saldo atual R$ X. Depois deste pagamento: R$ Y.” Confira o valor e a conta. O Tibé também avisa quando o <strong>saldo com agendados</strong> da conta ficaria negativo depois do pagamento, mesmo que a data seja futura: o aviso diz “O saldo com agendados vai ficar negativo.” Se quiser pagar mesmo assim, clique em <strong>Confirmar mesmo assim</strong>: a conta fica negativa, e o extrato mostra isso. A gaveta e a gerência são diferentes: elas não aceitam pagar mais do que têm de dinheiro.</>,
          <>Para dar mais prazo, clique em <strong>Adiar</strong> na conta e escolha a nova data. Para tirar a conta da lista (lançada por engano, por exemplo), clique em <strong>Arquivar</strong> e diga o motivo; a compra em si continua valendo. A conta arquivada vai para <strong>Arquivadas</strong>, o link acima da lista, e <strong>Voltar para a lista</strong> a traz de volta. Se a compra for cancelada, a conta dela sai do A pagar e não aparece nas Arquivadas. Adiar e arquivar são de quem cuida do dinheiro.</>,
          <>Para uma conta que não veio de compra (a conta avulsa), clique em <strong>Adicionar conta</strong>. Escolha a <strong>Loja</strong>, digite a <strong>Descrição</strong>, o <strong>Valor</strong> e o <strong>Vencimento</strong> e escolha o <strong>Subcentro</strong>: ele é obrigatório, porque é ele que diz onde a despesa cai no resultado.</>,
          <>Na lista, a coluna <strong>Subcentro</strong> mostra onde cada conta foi classificada, e o botão <strong>Reclassificar</strong> troca o subcentro. Veja <Link className="underline" href={`${B}/centros-de-custo#reclassificar`}>Centros de custo</Link>.</>,
          <>Toda conta avulsa precisa de um destinatário. O campo <strong>Destinatário</strong> abre em <strong>Fornecedor</strong>: escolha o fornecedor cadastrado, ou troque para <strong>Outros</strong> e digite o nome de quem recebe (a folha de pagamento, um profissional, a companhia de energia). Não existe mais a opção Nenhum.</>,
          <>Para achar o que já foi pago, abra a aba <strong>Pagas</strong>, a segunda do A pagar, e digite em <strong>Fornecedor ou pessoa</strong>. A busca não liga para acento nem para maiúscula. A lista mostra o <strong>Valor da conta</strong> e o quanto foi <strong>Pago</strong>, e embaixo aparece <strong>Total pago no filtro</strong>, só quando há busca. <strong>Limpar</strong> tira a busca e mantém o período. Conta antiga sem destinatário aparece como <strong>Sem destinatário</strong>.</>,
          <>Para corrigir quem recebeu, abra o detalhe da conta (clique no nome dela na aba Pagas) e clique em <strong>Mudar destinatário</strong>. O botão não aparece em conta de compra nem de frete, porque o fornecedor delas vem da compra.</>,
        ]}
        problemas={[
          {
            quando: "“Esta conta já tem pagamento registrado.” ao arquivar",
            fazer: <>Conta com pagamento não se arquiva. Estorne o pagamento antes, se foi engano. Veja <Link className="underline" href={`${B}/a-pagar#estornar`}>Estornar um pagamento</Link>.</>,
          },
          {
            quando: "O Financeiro do Tibé (da fazenda) não mostra essa conta",
            fazer: "É de propósito. As contas do Empório se pagam só aqui, porque aqui o pagamento tira dinheiro de uma gaveta ou conta. O Tibé recusa pagar uma conta do Empório.",
          },
          {
            quando: "Pagamento com multa, juros ou desconto: o botão com o total mostra mais ou menos do que a conta",
            fazer: "O botão soma o dinheiro que sai, e não o que a conta abate. Com multa, sai mais do que a conta valia; com desconto, sai menos. Veja a linha Dinheiro no painel.",
          },
          {
            quando: "“O valor passa do que falta” ao pagar uma conta",
            fazer: "O valor a pagar de uma conta não pode ser maior do que o que ainda está em aberto. Digite um valor menor ou igual ao que a linha mostra em Falta.",
          },
          {
            quando: "“Saldo insuficiente com a gerência da loja”",
            fazer: "A conta passa do que está com a gerência. Pague só uma parte, complete com Acrescentar outra saída ou, se a loja pede confirmação, confirme antes a sangria ou o malote que está aguardando o gerente.",
          },
          {
            quando: "“Em 20/12 havia R$ … na gaveta” ou “com a gerência”, ao usar uma data passada",
            fazer: "Naquele dia o dinheiro ainda não estava lá, mesmo que hoje esteja. Confira a data: use o dia em que o dinheiro saiu de verdade, ou pague por outro lugar. Vale também para compra paga na hora, crédito do franqueado, comissão e estorno.",
          },
          {
            quando: "O pagamento “ficou esperando aprovação”",
            fazer: <>O valor passou do teto da conta. O Dono ou o Gerente geral decide em <Link className="underline" href={`${B}/dinheiro#aprovacoes`}>Aprovações</Link>.</>,
          },
        ]}
      >
        <Figura id="financeiro-pagar" />
        <Figura id="pagar-parcial" />
        <Figura id="pagar-encargos" />
        <Figura id="saldo-negativo-aviso" />
        <Figura id="conta-avulsa-nova" />
        <Chamada tipo="saiba">
          <p>
            As comissões do Vendeu, Pagou com o mesmo nome, loja e vencimento aparecem numa linha só, como “Comissão · 12
            contas · R$ 340,00”. Clique na linha (a setinha ▸) para abrir as contas e marcar uma a uma. Marcar a linha
            inteira paga o grupo todo.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="estornar">Estornar um pagamento</Subtitulo>
      <Tarefa
        paraQueServe="Desfazer um pagamento feito por engano, ou só uma parte dele, sem apagar nada: o dinheiro volta e o pagamento fica no histórico."
        passos={[
          <>Na lista <strong>Contas a pagar</strong>, clique no subcentro da conta para abrir o detalhe dela. Se o pagamento já saiu da lista, na aba <strong>Pagas</strong> clique no nome da conta: abre o mesmo detalhe. Em <strong>Baixas</strong>, cada pagamento tem o botão <strong>Estornar</strong>. Só o Dono, o Gerente geral e o Financeiro veem esse botão.</>,
          <>No painel, <strong>Valor a estornar</strong> já vem com o que ainda pode voltar daquele pagamento. Para estornar só uma parte, digite um valor menor.</>,
          <>Escreva o <strong>Motivo</strong>: ele é obrigatório e fica à vista. Quem pode escolher a data do pagamento também escolhe a <strong>Data do estorno</strong>; os outros estornam hoje.</>,
          <>Clique em <strong>Estornar</strong>. O dinheiro volta, na data do estorno, para o lugar de onde saiu. O pagamento original continua na lista, marcado como estornado, e ao lado dele entra uma linha <strong>Estorno</strong> com o motivo. O que saiu <strong>Com a gerência</strong> volta para a gerência, sem precisar de caixa aberto. A conta volta a ficar em aberto ou parcial, pelo que foi estornado.</>,
          <>Se uma só operação pagou várias contas de uma vez, o detalhe de cada conta mostra também <strong>Estornar liquidação</strong>: ele estorna, de uma vez, todos os pagamentos daquela operação.</>,
          <>Na aba <strong>Pagas</strong>, a lista mostra o pagamento original com a marca <strong>Estornada</strong> e a linha <strong>Estorno</strong>, com o motivo. No extrato da conta, o estorno aparece como <strong>Estorno de baixa</strong>.</>,
        ]}
        problemas={[
          {
            quando: "Um pagamento com multa, juros ou desconto só deixa estornar o valor inteiro",
            fazer: "É de propósito: os encargos e o desconto voltam junto, e dividi-los em partes daria conta errada. O campo Valor a estornar fica travado no que resta. Para corrigir só uma parte, estorne tudo e pague de novo.",
          },
          {
            quando: "O botão Estornar não aparece",
            fazer: "O Gestor da loja não estorna: peça ao Dono, ao Gerente geral ou ao Financeiro. O botão também some quando o pagamento já foi todo estornado.",
          },
          {
            quando: "“O valor passa do que ainda pode voltar”",
            fazer: "Um pagamento não se estorna por mais do que valeu, somando os estornos anteriores. Digite o valor que o painel traz, ou menos.",
          },
          {
            quando: "O estorno de um pagamento que saiu da gaveta é recusado por falta de caixa aberto",
            fazer: <>O dinheiro volta para a gaveta da loja, e isso só acontece com um caixa aberto. Abra o caixa e estorne de novo.</>,
          },
          {
            quando: "O painel pede “Confirmar mesmo assim” ao estornar",
            fazer: "O dinheiro volta para um lugar que já não tem o saldo para isso, e a conta vai ficar negativa. Confira o aviso e, se estiver certo, confirme.",
          },
        ]}
      >
        <Figura id="estornar-baixa" />
        <Chamada tipo="saiba">
          <p>
            Cheque devolvido e boleto mandado para o fiado também aparecem como estorno no extrato, porque o dinheiro que tinha
            entrado volta. Para estornar um recebimento de fiado, veja{" "}
            <Link className="underline" href={`${B}/fiado#estornar-recebimento`}>Fiado</Link>.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="despesas-fixas">Despesas fixas</Subtitulo>
      <Tarefa
        paraQueServe="Cadastrar as contas que se repetem todo mês, como aluguel e luz, e dividir entre as lojas."
        passos={[
          <>Abra <strong>Financeiro</strong>, <strong>A pagar</strong>, aba <strong>Despesas fixas</strong>, e clique em <strong>Nova despesa fixa</strong>.</>,
          <>Digite o <strong>Nome</strong>, o <strong>Valor por mês</strong>, o <strong>Dia do vencimento</strong> e, se quiser, a <strong>Categoria</strong> e o <strong>Subcentro</strong> (sem escolha, a despesa vai para A classificar). Em <strong>Começa em</strong>, escolha o mês.</>,
          <>Em <strong>Dividir entre as lojas</strong>, divida em porcentagem ou em valor. A soma precisa fechar 100% ou o valor total.</>,
          <>Na despesa fixa a pagar, escolha o <strong>Destinatário</strong>: um <strong>Fornecedor</strong> cadastrado ou <strong>Outros</strong>, com o nome de quem recebe. Sem isso o painel recusa e diz “Escolha o fornecedor.” (ou “Informe o nome de quem recebe.”) embaixo do campo.</>,
          <>Clique em <strong>Cadastrar despesa</strong>. O sistema cria as contas dos próximos 12 meses, uma por loja e por mês.</>,
          <>Quando pagar, volte à aba <strong>Contas</strong>. Dá para pagar várias de uma vez.</>,
        ]}
        problemas={[
          { quando: "A divisão é recusada", fazer: "A soma das partes não fecha. Ajuste até dar 100% ou o valor total." },
          { quando: "A conta do mês veio com outro valor", fazer: "Pague com o valor real. O sistema corrige aquele mês." },
          {
            quando: "A despesa aparece com “Renovar”",
            fazer: "As contas dos 12 meses acabaram. Clique em Renovar para gerar mais.",
          },
        ]}
      >
        <Figura id="despesas-fixas" />
      </Tarefa>

      <Subtitulo>Rateio automático da despesa fixa</Subtitulo>
      <Tarefa
        paraQueServe="Dividir uma despesa entre as lojas sem fazer conta: o sistema divide pelo faturamento, pela área ou pelo número de funcionários."
        passos={[
          <>Em <strong>Ajustes</strong> e <strong>Lojas</strong>, preencha a <strong>Área (m²)</strong> e os <strong>Funcionários</strong> de cada loja. O Financeiro também pode preencher esses dois campos.</>,
          <>Em <strong>Despesas fixas</strong>, cadastre a despesa e, em <strong>Dividir entre as lojas</strong>, escolha <strong>Proporcional ao faturamento</strong>, <strong>Por área (m²)</strong> ou <strong>Por funcionários</strong>. Não precisa digitar a parte de cada loja.</>,
          "A despesa é dividida entre todas as lojas ativas. No faturamento, vale o que cada loja vendeu no mês anterior.",
          <>Só a conta do mês atual é criada de uma vez. A de cada mês seguinte nasce quando o mês chega, com a divisão daquele momento, a não ser que você peça antecedência (veja <strong>Gerar com antecedência</strong>, logo abaixo).</>,
          <>Na lista, a coluna <strong>Rateio</strong> mostra a parte de cada loja e avisa a loja que ficou sem base, por exemplo <strong>sem área cadastrada</strong>. Essa loja recebe zero.</>,
        ]}
        problemas={[
          {
            quando: "“O rateio automático divide entre todas as lojas”",
            fazer: "Só quem vê todas as lojas pode usar esse rateio. O Gestor de uma loja só não pode: peça ao Dono, ao Gerente geral ou ao Financeiro.",
          },
          {
            quando: "Uma loja ficou com zero",
            fazer: "Ela não tem a área, os funcionários ou o faturamento do mês anterior. Cadastre o dado em Lojas para as próximas contas.",
          },
          {
            quando: "Abri uma loja ou mudei os funcionários no meio do mês e o mês atual não mudou",
            fazer: "Na aba Despesas fixas, na despesa de rateio automático, clique em Recalcular este mês e confirme. O valor do mês é dividido de novo entre as lojas de hoje: as contas ainda não pagas são canceladas e nascem as novas. Se alguma conta do mês já foi paga, nada muda. Só vale para o mês atual ou os seguintes.",
          },
        ]}
      >
        <Figura id="despesa-rateio-automatico" />
      </Tarefa>

      <Subtitulo id="antecedencia">Gerar com antecedência</Subtitulo>
      <Tarefa
        paraQueServe="Ver no Fluxo de caixa a despesa dos próximos meses, mesmo no rateio automático, que só cria a conta quando o mês chega."
        passos={[
          <>Em <strong>Despesas fixas</strong>, abra a despesa de rateio automático em <strong>Editar</strong> (ou cadastre uma nova). O campo <strong>Gerar com antecedência (meses)</strong> só aparece quando o rateio é automático.</>,
          <>Digite de 0 a 12. Com <strong>0</strong>, a conta de cada mês nasce no mês, como sempre. Com <strong>2</strong>, as contas do mês atual e dos dois seguintes já existem: são três meses, e a lista diz “Gerada com 2 meses de antecedência”.</>,
          <>Clique em <strong>Salvar</strong>. As contas novas entram no <strong>Fluxo de caixa</strong> no dia do vencimento.</>,
        ]}
        problemas={[
          {
            quando: "Voltei a antecedência para 0 e as contas dos meses seguintes continuam lá",
            fazer: "É de propósito. Voltar para 0 só para de criar contas novas com antecedência: o que já nasceu não é apagado. Para tirar uma conta, cancele-a na aba Contas.",
          },
          {
            quando: "Não encontro o campo de antecedência",
            fazer: "Ele só existe no rateio automático (faturamento, área ou funcionários). Nos rateios em porcentagem ou em valor, as contas dos 12 meses já nascem de uma vez.",
          },
        ]}
      />

      <Subtitulo id="mudar-valor">Mudar o valor de uma despesa fixa</Subtitulo>
      <Tarefa
        paraQueServe="Registrar um reajuste (do aluguel, do condomínio) a partir de um mês, sem mexer nas contas que já foram pagas."
        passos={[
          <>Na linha da despesa, clique em <strong>Mudar valor</strong>. Digite o <strong>Novo valor por mês</strong>, escolha em <strong>Vale a partir de</strong> o mês em que ele começa (do mês atual em diante) e escreva o <strong>Motivo</strong>, que fica no histórico.</>,
          <>Clique em <strong>Registrar mudança</strong>. Os meses que ainda vão nascer já nascem com o valor novo. As contas que já existem <strong>não mudam sozinhas</strong>: o painel <strong>Mudanças de valor</strong> abre com a lista delas.</>,
          <>Cada conta aberta mostra “valor atual para valor novo” e o botão <strong>Aplicar</strong>. Clique em <strong>Aplicar</strong> só nas que quiser mudar: uma de cada vez. A conta atualizada passa a dizer “já está com o valor novo”.</>,
          <>A conta que já tem pagamento fica marcada como <strong>não alterada: já tem pagamento</strong> e não tem botão: o valor dela nunca muda. Para ver o histórico de novo, clique em <strong>Mudanças de valor</strong> na linha.</>,
        ]}
        problemas={[
          {
            quando: "Aparece “Já existe uma mudança de valor para esse mês”",
            fazer: "Só cabe uma mudança por mês em cada despesa. Escolha outro mês em Vale a partir de.",
          },
          {
            quando: "Cliquei em Aplicar e a conta não mudou",
            fazer: "Ela recebeu um pagamento no meio do caminho. A lista é lida de novo e a conta passa a aparecer como não alterada.",
          },
        ]}
      />

      <Subtitulo id="recorrente-a-receber">Recorrente a receber</Subtitulo>
      <Tarefa
        paraQueServe="Cadastrar o que alguém paga a você todo mês, como o aluguel de uma barraca, e ver o dinheiro no A receber e no Fluxo de caixa."
        passos={[
          <>Em <strong>Despesas fixas</strong>, clique em <strong>Novo recorrente a receber</strong>. O painel já vem com o <strong>Tipo</strong> A receber.</>,
          <>Digite o <strong>Nome</strong>. Em <strong>Quem vai pagar</strong>, escolha <strong>Cliente do Empório</strong> e procure o cliente, ou escolha <strong>Outro (nome livre)</strong> e digite o nome de quem deve (não precisa ser cliente cadastrado).</>,
          <>Escolha o <strong>Subcentro de receita</strong>, que é obrigatório, e preencha o <strong>Valor por mês</strong>, o <strong>Dia do vencimento</strong>, o mês em <strong>Começa em</strong> e a parte de cada loja.</>,
          <>Clique em <strong>Cadastrar recorrente</strong>. O sistema cria uma conta a receber por loja e por mês, com o nome de quem deve. Elas aparecem em <strong>A receber</strong> e no <strong>Fluxo de caixa</strong>, no dia do vencimento.</>,
        ]}
        problemas={[
          {
            quando: "Quero que isso apareça como venda",
            fazer: "Não aparece: o recorrente a receber nunca gera venda, nem entra no Resultado da Loja. Ele vale no que a pessoa deve, no A receber e no fluxo.",
          },
          {
            quando: "Preciso trocar o tipo ou quem paga",
            fazer: "O tipo não muda depois de criado. Em Editar, “Manter” deixa quem paga como está, e trocar pede escolher de novo.",
          },
        ]}
      />

      <Subtitulo id="vendeu-pagou">Vendeu, Pagou</Subtitulo>
      <Tarefa
        paraQueServe="Contar na margem as despesas que nascem junto com a venda, como comissão, entrega e taxa de cartão."
        passos={[
          <>Abra <strong>Financeiro</strong>, <strong>A pagar</strong>, aba <strong>Vendeu, Pagou</strong>, e clique em <strong>Nova regra</strong>.</>,
          "Escolha a loja, o nome (por exemplo, Entrega), o cálculo (percentual, valor fixo ou embalagem que sai do estoque) e, se quiser, o subcentro (sem escolha, vai para A classificar), a forma de pagamento e o produto a que ela vale.",
          <>Clique em <strong>Cadastrar regra</strong>. A cada venda, o sistema reconhece a despesa na margem. O dinheiro só sai quando você paga a conta, na aba <strong>Contas</strong>.</>,
        ]}
      />
      <Chamada tipo="saiba">
        <p>
          O desconto não entra no Vendeu, Pagou: ele diminui a venda. A taxa de cartão é descontada do valor que você
          vai receber.
        </p>
      </Chamada>
    </div>
  );
}

/** Estatísticas: as cinco abas, o filtro único e os relatórios para imprimir. */
export function ParteDeEstatisticas() {
  return (
    <div className="space-y-2">
      <p>
        <strong>Estatísticas</strong> é um item solto do menu de <strong>Meu Empório</strong>, e reúne os números da loja num
        lugar só. É do Gestor, do Gerente geral, do Financeiro e do Dono. O Vendedor e o Caixa não veem. No alto há um filtro de
        período, que vale para todas as abas, e a loja vem do botão <strong>Loja</strong>, no topo da tela.
      </p>
      <Chamada tipo="saiba">
        <p>
          O filtro tem <strong>Hoje</strong>, <strong>7 dias</strong>, <strong>Este mês</strong>, <strong>Mês passado</strong> e{" "}
          <strong>Escolher datas</strong> (com <strong>De</strong> e <strong>Até</strong>, e o botão <strong>Aplicar</strong>).
          Sem escolher nada, vale Este mês. O botão <strong>Loja</strong> só aparece para quem tem duas lojas ou mais: com
          uma loja só, os números já são dela.
        </p>
      </Chamada>

      <Subtitulo id="visao-geral">Visão geral</Subtitulo>
      <Tarefa
        paraQueServe="Ver, numa tela só, como vão as vendas, o dinheiro e o resultado, e saltar para o detalhe."
        passos={[
          <>Abra <strong>Estatísticas</strong>. A aba <strong>Visão geral</strong> abre primeiro.</>,
          <>O cartão <strong>Vendas</strong> mostra quanto se vendeu no período, a comparação com o mesmo trecho do mês anterior, as barras por dia, o produto que mais vendeu, o melhor vendedor e quantos produtos ficaram parados.</>,
          <>O cartão <strong>Financeiro</strong> só aparece para quem cuida do dinheiro. Ele olha de hoje para a frente e não usa o período do filtro.</>,
          <>O cartão <strong>Resultado</strong> mostra o resultado do mês da data final do período e o ponto de equilíbrio. Se você alcança várias lojas e deixou o botão <strong>Loja</strong> em Todas, ele mostra a soma e uma linha por loja: escolha uma loja para ver o ponto de equilíbrio.</>,
          <>O link no pé de cada cartão (<strong>Ver vendas ›</strong>, <strong>Ver financeiro ›</strong>, <strong>Ver resultado ›</strong>) abre a aba dele.</>,
        ]}
      >
        <Figura id="estatisticas-visao-geral" />
      </Tarefa>

      <Subtitulo id="vendas">Vendas</Subtitulo>
      <Tarefa
        paraQueServe="Ver quem vendeu, o que vendeu e o que ficou parado, no período e na loja escolhidos. Serve para acertar a comissão."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>Vendas</strong>.</>,
          "Escolha o período no filtro do alto. Os dois dias das pontas entram na conta.",
          "Se tiver mais de uma loja, escolha a loja no botão Loja, no topo. Deixe em Todas para somar as lojas que você alcança. O Gestor vê só as lojas dele.",
          "Leia os blocos, de cima para baixo. A Curva ABC vem primeiro.",
        ]}
        problemas={[
          {
            quando: "Aparece “Período inválido. Mostrando este mês.”",
            fazer: "A data final não pode ser antes da inicial, e o período vai até 366 dias. Corrija De e Até.",
          },
          {
            quando: "Um produto não aparece em Produtos parados",
            fazer: "Só entra o produto com preço na loja, que não está arquivado e tem estoque positivo hoje. Produto sem preço na loja ou sem estoque fica de fora.",
          },
        ]}
      >
        <Figura id="relatorios-periodo" />
      </Tarefa>

      <Subtitulo>Os blocos de vendas</Subtitulo>
      <ul className="list-disc space-y-2 pl-5 text-texto marker:text-texto-discreto">
        <li>
          <strong>Por origem</strong>: quanto vendeu o balcão e quanto vendeu o e-commerce, com o número de vendas, o
          faturamento, o frete cobrado e a parte de cada um no faturamento. O faturamento não
          inclui o frete, que aparece em coluna própria. Com mais de uma loja, a mesma quebra vem para cada loja.
        </li>
        <li>
          <strong>Vendas por vendedor</strong>: quantas vendas, o total, o ticket médio e a comissão de cada um, pelo
          cadastro de Vendedores, com a linha Sem vendedor. A comissão é a gerada no período, já sem a das devoluções. O
          vendedor é quem atendeu, não quem registrou no caixa. As vendas de franqueado ficam no bloco
          <strong> Vendas de franqueados</strong>, com o crédito de cada um.
        </li>
        <li>
          <strong>Vendas por produto</strong>: a quantidade, na unidade-base, e o total de cada produto, do maior total para
          o menor.
        </li>
        <li>
          <strong>Produtos parados</strong>: têm preço na loja, estoque positivo hoje e não venderam nada no período. Cada
          linha traz o estoque, a última venda, os dias sem vender, a última compra, o custo unitário e o capital parado
          (estoque vezes custo). Quem nunca vendeu aparece como <strong>Nunca vendeu</strong>. Com mais de uma loja, cada
          linha diz a loja.
        </li>
        <li>
          <strong>Vendas por loja</strong>: quantas vendas, o total e o ticket médio de cada loja.
        </li>
        <li>
          <strong>PIX por conta</strong>: para cada conta bancária, quantos pagamentos em PIX e quanto valeram, das vendas
          que o relatório conta no período, no total e por loja. Serve para conferir o que entrou em cada conta.
        </li>
      </ul>
      <Chamada tipo="saiba">
        <p>
          Venda cancelada não conta. A devolução feita no período desconta do vendedor e da loja da venda original, mesmo
          que a venda seja de antes do período. Por isso um total pode ficar negativo. A venda nova de uma troca soma no
          total, mas não conta como mais uma venda.
        </p>
      </Chamada>

      <Subtitulo id="curva-abc">Curva ABC</Subtitulo>
      <Tarefa
        paraQueServe="Ver os poucos produtos e clientes que fazem a maior parte das vendas, para cuidar do estoque, da promoção e do relacionamento."
        passos={[
          <>Na aba <strong>Vendas</strong>, escolha o período e a loja e veja a <strong>Curva ABC</strong>.</>,
          <>Escolha <strong>Produtos</strong> ou <strong>Clientes</strong>, e a medida: <strong>Faturamento</strong>, <strong>Lucro bruto (venda menos dedução e custo)</strong> ou <strong>Contribuição (lucro menos a despesa da venda)</strong>. Quem não vê o lucro não recebe a escolha da medida.</>,
          <>A lista vem do maior para o menor. Com os limites de fábrica, <strong>A</strong> são os que, somados, chegam a 80% do total; <strong>B</strong>, os que levam de 80% a 95%; <strong>C</strong>, o resto. A frase no alto da curva diz os limites que valem (por exemplo, “A até 80%, B até 95%”): mude-os em <Link className="underline" href={`${B}/configuracoes#resultados`}>Configurações, seção Resultados</Link>.</>,
          <>No alto, o resumo diz quantos itens tem cada classe e quanto eles somam. A coluna <strong>Acumulado</strong> mostra até onde a soma chegou em cada linha.</>,
          <>Quem ficou com valor <strong>zero ou negativo</strong> (por exemplo, o produto vendido abaixo do custo, na medida Lucro ou Contribuição) não entra em A, B nem C: aparece no bloco <strong>Zero ou negativo</strong>, embaixo, fora do acumulado.</>,
          <>Em <strong>Relatórios para imprimir</strong>, a curva sai em folha ou em planilha com a medida escolhida, os limites e o bloco Zero ou negativo.</>,
        ]}
        problemas={[
          {
            quando: "Aparece “Sem vendas positivas no período”",
            fazer: "No período e na loja escolhidos não houve venda, ou tudo foi devolvido. Mude o período ou a loja.",
          },
          {
            quando: "Um produto aparece com “sem custo” ou “custo estimado”",
            fazer: "No Lucro, a venda saiu sem a compra lançada ou com o custo provisório. Lance a compra para o custo ficar certo.",
          },
          {
            quando: "Aparece “sem a dedução sobre a venda (não informada)”",
            fazer: <>No Lucro e na Contribuição, a dedução sobre a venda ainda não foi informada, e o valor sai sem ela. Informe-a em <Link className="underline" href={`${B}/configuracoes#resultados`}>Configurações, seção Resultados</Link>.</>,
          },
          {
            quando: "Um produto que vendeu bem está no bloco “Zero ou negativo”",
            fazer: "Na Contribuição, ele vendeu, mas o custo e a despesa da venda passaram do que entrou. Compare com o Faturamento: no Faturamento ele aparece nas classes.",
          },
        ]}
      >
        <Figura id="curva-abc-contribuicao" />
        <Chamada tipo="saiba">
          <p>
            Nos Clientes, o Consumidor final e as vendas sem cliente ficam fora da curva, numa linha à parte: eles juntam
            todo mundo que não se identificou. O Lucro da curva é a venda menos o custo da mercadoria (menos a dedução, quando
            ela está informada). A Contribuição ainda tira a despesa variável da venda: o &quot;Vendeu, Pagou&quot;, a taxa do
            cartão, o frete pago ligado à venda, a comissão do vendedor e o crédito de franqueado das vendas antigas. Na
            devolução, a parte da comissão e do crédito volta. O{" "}
            <Link className="underline" href={`${B}/estatisticas#resultado`}>Resultado</Link> também desconta o que não nasce de uma
            venda, como as despesas fixas e as perdas, então os números não são iguais.
          </p>
        </Chamada>
      </Tarefa>

      <Subtitulo id="dinheiro">Financeiro, a aba que olha para a frente</Subtitulo>
      <Tarefa
        paraQueServe="Saber quem deve há quanto tempo, o que vence a pagar, onde está o dinheiro e se ele vai dar para pagar o que vem pela frente."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>Financeiro</strong>. Ela só aparece para quem cuida do dinheiro: o Financeiro, o Gerente geral e o Dono.</>,
          <><strong>A receber por idade</strong> mostra cada cliente com o que deve em dia e o que está vencido há 1 a 15 dias, 16 a 30 dias ou mais de 30. Conta a receber de quem não tem cadastro aparece com o nome digitado.</>,
          <><strong>A pagar por vencimento</strong> junta as contas dos próximos 30 dias por semana e por nome. O que já venceu fica na primeira semana, com a marca <strong>Vencido</strong>. As contas sem data de vencimento ficam no quadro <strong>Sem vencimento</strong>, fora das semanas.</>,
          <><strong>Posição de caixa por lugar</strong> mostra o saldo de hoje de cada gaveta, gerência e conta, e o que entrou e saiu no período do filtro.</>,
          <>O último bloco é o <strong>Fluxo de caixa</strong>, dia a dia. Ele usa o período do filtro lá em cima (<strong>Hoje</strong>, <strong>7 dias</strong>, <strong>Este mês</strong> ou <strong>Escolher datas</strong>, até 366 dias, e pode olhar para a frente). Os dias que já passaram mostram o dinheiro que de fato entrou e saiu; de hoje em diante é projeção. No alto vêm o <strong>Saldo inicial</strong>, antes do primeiro dia, e o <strong>Saldo final</strong>, no último.</>,
          <>Os botões <strong>Dia</strong>, <strong>Semana</strong>, <strong>Mês</strong>, <strong>Trimestre</strong>, <strong>Semestre</strong> e <strong>Ano</strong> escolhem como juntar os dias. Cada linha mostra as <strong>Entradas</strong>, as <strong>Saídas</strong>, o saldo inicial e o final do grupo, e o <strong>Menor saldo</strong> e o <strong>Maior saldo</strong> de fim de dia, cada um com a data em que aconteceu. A soma dos grupos é sempre a soma dos dias.</>,
          <>O dia em que o saldo fica abaixo de zero é um <strong>dia crítico</strong>. A faixa vermelha <strong>dias com saldo negativo</strong> lista os primeiros doze (e diz “e mais” quantos faltam), a linha do grupo ganha o selo <strong>saldo negativo</strong>, e o valor traz a palavra “(negativo)” escrita: é o aviso de que o dinheiro aperta, e a data em que isso começa.</>,
          <>A transferência entre duas contas da mesma empresa não aparece: o dinheiro só mudou de lugar. Quem tem mais de uma empresa escolhe a empresa em <strong>Empresa</strong>, acima dos botões, e o fluxo passa a contar só as contas e lojas dela.</>,
          <>A data de cada conta no futuro é a <strong>previsão</strong>, quando há, e o vencimento quando não há. O fiado e a conta a pagar cuja data já passou, sem previsão que a leve para a frente, não entram em dia nenhum: ficam na faixa <strong>Atrasados sem previsão</strong>, logo abaixo da tabela, com a quantidade e o total a receber e a pagar. Essa faixa fica <strong>fora do saldo projetado</strong>. Clique em <strong>Prever</strong> na conta (veja <Link className="underline" href={`${B}/dinheiro#previsao`}>Financeiro</Link>) e ela volta para o dia da data prevista. A conta sem vencimento fica no quadro <strong>Sem vencimento</strong>.</>,
          <>Cada relatório tem dois botões. <strong>Baixar planilha</strong> entrega um arquivo que o Excel abre sem ajuste (colunas separadas por ponto e vírgula, números com vírgula e datas no formato dia/mês/ano). <strong>Imprimir ou salvar em PDF</strong> abre uma folha A4 em outra aba, com o nome da empresa e a data de emissão: clique em <strong>Imprimir</strong> e escolha a impressora ou “Salvar como PDF”. No fluxo de caixa, os dois levam o período, o agrupamento e a empresa que estão na tela.</>,
        ]}
        problemas={[
          {
            quando: "Os números do a receber e do a pagar não mudam quando escolho outro período",
            fazer: "É de propósito. O a receber e o a pagar olham de hoje para a frente. Usam o período do filtro a posição por lugar e o fluxo de caixa.",
          },
          {
            quando: "O fluxo recusa o período",
            fazer: "O período vai até 366 dias, e a data final até 400 dias depois de hoje. Escolha datas mais curtas, ou agrupe por mês para ver um intervalo longo.",
          },
          {
            quando: "A despesa fixa dos meses seguintes vem com a marca “estimativa”",
            fazer: "É uma despesa com rateio automático que ainda não nasceu. O valor usa a divisão de hoje e pode mudar quando o mês chegar.",
          },
          {
            quando: "Uma conta bancária não entra quando escolho uma loja",
            fazer: "Na Posição de caixa por lugar (e no cartão Financeiro da Visão geral) de uma loja entra só a conta marcada apenas para ela em Lojas desta conta. A conta sem loja marcada, ou marcada para mais de uma, entra só com o botão Loja em Todas. O Fluxo de caixa não muda com a loja: ele soma todas as lojas e contas da empresa.",
          },
        ]}
      >
        <Figura id="financeiro-projecao" />
        <Figura id="financeiro-relatorios" />
      </Tarefa>

      <Subtitulo id="resultado">Resultado e ponto de equilíbrio</Subtitulo>
      <Tarefa
        paraQueServe="Saber se a loja deu lucro no mês e quanto falta para pagar as despesas fixas."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>Resultado</strong>. O resultado é sempre de um mês: vale o mês da data final do período. Se o período pega mais de um mês, a tela avisa qual mês mostra.</>,
          <>Escolha a loja no botão <strong>Loja</strong>, no topo. Quem tem uma loja só já vê o resultado dela. O Dono e o Gerente geral podem deixar em Todas e ver tudo somado. Quem alcança só algumas lojas vê, em Todas, a soma e <strong>Loja por loja</strong>, sem o detalhe do mês.</>,
          "Leia de cima para baixo: vendas, menos o custo, menos o Vendeu, Pagou, dá a margem.",
          "Logo abaixo ficam as perdas e quebras, em linha separada, para você ver quanto custaram.",
          "Depois descontam-se as despesas fixas e sobra o resultado.",
          <>O quadro <strong>Custo do cartão</strong> diz quantos por cento do que a loja vendeu no cartão no mês foi para a taxa da maquininha e para a antecipação. Abaixo dele estão o valor vendido no cartão, a taxa e a antecipação. Sem venda no cartão no mês, o quadro diz isso.</>,
          <>O <strong>Ponto de equilíbrio</strong> mostra quanto a loja precisa vender para cobrir as fixas, e quanto falta. O <strong>Acompanhamento do mês</strong> mostra o ritmo, dia a dia.</>,
          <>Dentro do <strong>Vendeu, Pagou</strong> estão as <strong>Comissões</strong>, que são as dos vendedores, já descontadas da margem. Perto do fim ficam as linhas de repasse: <strong>Frete de entrega (repasse)</strong> e <strong>Créditos de franqueado (repasse)</strong>. O dinheiro do crédito entra e sai do caixa, mas não é venda, custo nem lucro. Ele aparece separado, discriminado em recebido nas vendas e pago aos franqueados, fora do faturamento e da margem. A linha dos créditos só aparece quando houve crédito no mês. A venda feita em 15/12/2026, quando a loja pagava o crédito, ficou como foi: nela o crédito entra em Comissões, como despesa de comissão.</>,
          <>Embaixo, <strong>Produtos do mês</strong> lista os que mais vendem e os que mais dão margem, e <strong>Vendas com margem negativa</strong> mostra onde o prejuízo está.</>,
        ]}
        problemas={[
          {
            quando: "O resultado vem marcado como estimado",
            fazer: "Algum custo está provisório ou falta (venda sem compra lançada, estoque inicial sem custo), ou uma despesa fixa ainda não foi paga. Lance a compra ou o custo e o selo some.",
          },
          {
            quando: "Aparece “sem dados ainda” no ponto de equilíbrio",
            fazer: "A loja ainda não vendeu. Com menos de dez vendas no mês, o sistema usa os últimos 30 dias.",
          },
          {
            quando: "O ponto de equilíbrio diz que a loja não se paga",
            fazer: "A margem está zero ou negativa. Revise preço e custo. A lista de vendas com margem negativa mostra onde o prejuízo está.",
          },
          {
            quando: "Em Todas, só vejo a soma e Loja por loja",
            fazer: "Você alcança só algumas lojas. Escolha uma loja no botão Loja para ver o mês detalhado.",
          },
        ]}
      >
        <Figura id="resultado-loja" />
        <Figura id="resultado-equilibrio" />
      </Tarefa>

      <Subtitulo id="imprimir">Relatórios para imprimir</Subtitulo>
      <Tarefa
        paraQueServe="Ter a folha pronta, ou a planilha, de cada relatório, para imprimir, guardar ou levar ao contador."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>Relatórios para imprimir</strong>. Os relatórios vêm em grupos: <strong>Vendas</strong>, <strong>Financeiro</strong> (só para quem cuida do dinheiro) e <strong>Resultado</strong>.</>,
          <>Cada relatório tem dois botões: <strong>Imprimir ou PDF</strong>, que abre a folha A4 em outra aba, e <strong>Planilha</strong>, que baixa o arquivo para o Excel.</>,
          <>Os dois usam o período do filtro e a loja do topo. O resultado do mês vale o mês da data final.</>,
        ]}
        problemas={[
          {
            quando: "A folha sai com datas diferentes das que escolhi",
            fazer: "A pagar por vencimento olha sempre os próximos 30 dias, a partir de hoje. O Fluxo de caixa usa o período do filtro.",
          },
        ]}
      />
      <Chamada tipo="dica">
        <p>
          Os blocos de vendas contam vendas, não lucro. Para saber se a loja deu lucro, olhe o Resultado. As comissões
          dos vendedores entram no Resultado como despesa; o crédito do franqueado aparece como repasse, separado. Veja <Link className="underline" href={`${B}/franqueados`}>Franqueados</Link> e <Link className="underline" href={`${B}/vendedores`}>Vendedores</Link>.
        </p>
      </Chamada>
    </div>
  );
}

export function ParteDeItens() {
  return (
    <div className="space-y-2">
      <p>
        A aba <strong>Itens</strong> fica entre <strong>Resultado</strong> e <strong>DRE</strong>, em <strong>Estatísticas</strong>.
        Ela mostra quanto cada produto (ou cada categoria) vendeu, custou e deixou de lucro no período. É do Gestor (só da loja dele),
        do Gerente geral, do Financeiro e do Dono.
      </p>
      <Chamada tipo="saiba">
        <p>
          A despesa variável de um item é só a que nasceu da venda dele: o <strong>Vendeu, Pagou</strong>, a taxa do cartão, o frete pago
          ligado à venda, a comissão do vendedor e o crédito de franqueado das vendas antigas, repartidos pelo valor dos itens de cada
          venda. Na devolução, a parte da comissão e do crédito volta. O que não está ligado a uma venda não é espalhado: aparece em
          <strong> O que falta</strong>, como despesa não rateada, com o valor.
        </p>
      </Chamada>

      <Subtitulo id="ler">Ler o resultado por item</Subtitulo>
      <Tarefa
        paraQueServe="Saber quais produtos dão lucro de verdade, depois do custo e das despesas da venda, e quanto custa repor cada um."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>Itens</strong>. O período é o do filtro do topo (até 366 dias) e a loja é a do botão <strong>Loja</strong>. Quem alcança todas as lojas também escolhe a <strong>Empresa</strong>.</>,
          <>Em <strong>Agrupar por</strong>, escolha <strong>Produto</strong> ou <strong>Categoria</strong>. Use os filtros <strong>Categoria</strong>, <strong>Marca</strong>, <strong>Fornecedor</strong>, <strong>Vendedor</strong> e <strong>Cliente</strong>, e <strong>Buscar produto</strong> para procurar pelo nome.</>,
          <>Cada linha traz a quantidade, o preço médio, o desconto, o vendido, as deduções, a receita líquida, o CMV (o custo da mercadoria vendida), a despesa variável, o <strong>markup</strong> (quanto se vendeu a mais sobre o custo), o <strong>lucro bruto</strong>, a <strong>contribuição</strong> (o lucro bruto menos a despesa variável), as duas margens e quanto o item pesa no vendido, no lucro bruto e na contribuição. A última linha é o <strong>Total</strong>, recalculado sobre a soma: nunca é a média das linhas.</>,
          <>Ao agrupar por produto, a coluna da reposição mostra o <strong>custo congelado</strong> (o custo que a venda guardou) ao lado da <strong>última compra</strong>: a data, o valor e o fornecedor. As duas visões nunca se somam, e nada disso mexe no estoque.</>,
          <>No alto, <strong>O que falta</strong> lista as lacunas: dedução sobre a venda não informada, custo estimado ou ausente e as despesas variáveis não rateadas.</>,
          <>Para guardar, clique em <strong>Imprimir</strong> ou em <strong>Exportar planilha</strong>, que baixa o que está na tela para o Excel.</>,
          <>Na aba <strong>Resultado</strong>, o link <strong>Ver todos os itens</strong>, embaixo do top 10, abre esta aba no mês do quadro.</>,
        ]}
        problemas={[
          {
            quando: "Um valor diz “não informado” em vez de R$ 0,00",
            fazer: <>É de propósito: o sistema não escreve zero no lugar do que não sabe. A dedução sobre a venda se informa em <Link className="underline" href={`${B}/configuracoes#resultados`}>Configurações, seção Resultados</Link>. Enquanto faltar, a receita líquida leva a marca <strong>sem a dedução</strong>.</>,
          },
          {
            quando: "O markup ou a margem aparece como “sem base”",
            fazer: "O item não tem custo (CMV zero) ou não vendeu nada no período: não existe percentual para calcular.",
          },
          {
            quando: "“Nenhuma venda nos itens escolhidos”",
            fazer: "Nenhum item bate com os filtros e a busca no período. Limpe um filtro ou mude as datas.",
          },
          {
            quando: "O produto diz “Sem compra registrada” na reposição",
            fazer: "Nenhuma compra desse produto foi lançada nas lojas do escopo. Lance a compra para a reposição aparecer.",
          },
        ]}
      >
        <Figura id="itens-resultado" />
      </Tarefa>
    </div>
  );
}

export function ParteDeDre() {
  return (
    <div className="space-y-2">
      <p>
        A <strong>DRE</strong> é a aba ao lado de <strong>Resultado</strong>, em <strong>Estatísticas</strong>. Ela conta o que a loja
        ganhou e gastou, da venda até o lucro líquido, linha por linha. É do Gestor (só da loja dele), do Gerente geral, do
        Financeiro e do Dono.
      </p>
      <Chamada tipo="saiba">
        <p>
          A DRE conta <strong>todas</strong> as despesas, cada uma pelo subcentro onde foi lançada. O quadro da aba{" "}
          <strong>Resultado</strong> conta só as despesas fixas, por isso os dois resultados diferem. Cada aba traz essa nota na tela.
        </p>
      </Chamada>

      <Subtitulo id="ler">Ler a DRE</Subtitulo>
      <Tarefa
        paraQueServe="Ver, numa tabela só, quanto entrou, o que custou, o que sobrou depois das despesas e dos impostos, de uma empresa, de uma loja ou de tudo junto."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>DRE</strong>. Em <strong>Escopo</strong>, escolha <strong>Consolidada</strong> (todas as empresas), <strong>Uma empresa</strong> ou <strong>Uma loja</strong>. Quem alcança só algumas lojas vê só a DRE de loja.</>,
          <>Em <strong>De</strong> e <strong>Até</strong>, escolha os meses. O período vai de 1 a 12 meses, e sem escolher nada vale o mês de hoje.</>,
          <>Escolha o regime. <strong>Competência</strong> conta a venda e a despesa no mês em que aconteceram, mesmo que o dinheiro ainda não tenha entrado ou saído. <strong>Caixa</strong> conta só o dinheiro que entrou e saiu nas contas, pela data do movimento.</>,
          <>Leia a tabela de cima para baixo. Cada linha tem o <strong>Valor</strong> e o percentual: em competência, sobre o valor vendido; em caixa, sobre as entradas. As linhas de despesa trazem uma seta: clique no nome para abrir os subcentros que a formam.</>,
          <>No alto, o bloco <strong>O que falta para esta DRE ficar completa</strong> lista as lacunas: despesas sem classificação, custo estimado, dedução ou regime sem informar. Receita que caiu no <strong>Receitas a classificar</strong> (ou foi lançada sem centro de custo) não entra em <strong>Outras receitas operacionais</strong>: aparece na linha <strong>Receitas sem classificação</strong>, e o aviso pede para conferir antes de ler o EBITDA.</>,
          <>Para guardar, clique em <strong>Imprimir</strong> (a página sai sem menu e sem botões) ou em <strong>Exportar planilha</strong>, que baixa um arquivo para o Excel, com as linhas, os valores e os percentuais.</>,
        ]}
        problemas={[
          {
            quando: "A linha diz “não informado” em vez de um valor",
            fazer: <>É de propósito: o sistema não escreve R$ 0,00 no lugar do que não sabe. A dedução sobre a venda e o regime de impostos se informam em <Link className="underline" href={`${B}/configuracoes#resultados`}>Configurações, seção Resultados</Link>. Enquanto faltarem, as linhas depois da dedução levam a marca <strong>sem a dedução</strong>: foram calculadas sem ela.</>,
          },
          {
            quando: "Aparece “Período inválido. Mostrando este mês.”",
            fazer: "O mês inicial não pode ser depois do final, e o período vai até 12 meses. Escolha de novo em De e Até.",
          },
          {
            quando: "Em Caixa, a linha “Entre empresas” aparece separada",
            fazer: "É dinheiro que passou de uma empresa do grupo para outra. Ele não é lucro nem despesa de ninguém, então fica fora do resultado de caixa, logo abaixo, sob “Fora do resultado”.",
          },
        ]}
      >
        <Figura id="dre-quadro" />
      </Tarefa>

      <Subtitulo id="origem">De onde vem cada valor</Subtitulo>
      <Tarefa
        paraQueServe="Conferir de quais vendas, devoluções e lançamentos um valor da DRE foi feito, sem sair da tela."
        passos={[
          <>Na tabela, clique no próprio <strong>valor</strong> da linha (ou no valor de um subcentro, aberto pela seta). Os resultados calculados, como Lucro bruto, não abrem: eles são a conta das linhas de cima.</>,
          <>Embaixo da tabela aparece <strong>Origem</strong>, com a data, o que é, o valor e o link <strong>Abrir</strong> de cada item. O link leva à venda ou ao lançamento.</>,
          <>A lista mostra até 500 itens, e a tela avisa quando há mais. Para voltar só à tabela, clique em <strong>Fechar a origem</strong>.</>,
        ]}
        problemas={[
          {
            quando: "Um item da origem não tem o link Abrir",
            fazer: "Perdas, diferenças de caixa e de entrega e transferências não têm uma tela própria para abrir: o item mostra a data, a descrição e o valor.",
          },
        ]}
      >
        <Figura id="dre-origem" />
      </Tarefa>

      <Subtitulo id="comparar">Comparar com outro período, safra ou loja</Subtitulo>
      <Tarefa
        paraQueServe="Ver, linha a linha, o quanto a DRE mudou em relação a outro período, a uma safra ou a outra empresa ou loja."
        passos={[
          <>Na aba <strong>DRE</strong>, em <strong>Comparar com</strong>, escolha: <strong>Período anterior</strong> (o mesmo número de meses, logo antes), <strong>Mesmo período do ano anterior</strong>, <strong>Período livre</strong> (escolha <strong>Comparar de</strong> e <strong>Comparar até</strong>, de 1 a 12 meses), <strong>Safra</strong> ou <strong>Outra empresa ou loja</strong>. <strong>Nada</strong> volta à DRE simples.</>,
          <>A comparação é sempre por mês inteiro. Com <strong>Safra</strong>, escolha a safra cadastrada em <Link className="underline" href={`${B}/configuracoes#resultados`}>Configurações, seção Resultados</Link>: a DRE conta os meses inteiros que ela toca, e a tela avisa quando a safra não começa no dia 1 ou não termina no último dia. Safra com mais de 12 meses a tela recusa: use o período livre.</>,
          <><strong>Outra empresa ou loja</strong> compara os mesmos meses de dois escopos, e só aparece para quem alcança todas as lojas. Escolha se é uma empresa ou uma loja e qual.</>,
          <>A tabela ganha as colunas <strong>Comparado</strong>, <strong>Variação R$</strong> (a base menos o comparado), <strong>Variação %</strong> (a variação sobre o comparado) e <strong>p.p.</strong> (a diferença, em pontos percentuais, da coluna de percentual). Em cima, a frase diz com o que a DRE foi comparada.</>,
          <>O atalho <strong>Atalho: meses de uma safra</strong>, no filtro, preenche <strong>De</strong> e <strong>Até</strong> com os meses da safra que você escolher. Serve para ver a DRE da safra inteira sem escolher mês a mês. A DRE vai até 12 meses: se a safra tiver mais, o atalho preenche os 12 primeiros e a tela avisa &quot;A safra tem mais de 12 meses: a DRE mostra os 12 primeiros.&quot;</>,
          <><strong>Exportar planilha</strong> baixa a DRE comparada, com as mesmas colunas.</>,
        ]}
        problemas={[
          {
            quando: "A variação diz “não informado”",
            fazer: "Um dos lados não tem o valor (por exemplo, a dedução ainda não foi informada). O sistema não inventa zero: informe o dado em Configurações.",
          },
          {
            quando: "A variação em porcentagem diz “sem base”",
            fazer: "O período comparado ficou em zero nessa linha, e não existe porcentagem sobre zero. Veja a variação em reais.",
          },
          {
            quando: "Aparece o aviso de período incompleto",
            fazer: "Um dos lados inclui o mês em curso, que ainda não terminou: os números dele estão incompletos e a comparação tende a mostrar queda.",
          },
          {
            quando: "“Não foi possível comparar”",
            fazer: "O motivo vem escrito logo abaixo (por exemplo, período livre com mais de 12 meses ou safra comprida demais). Corrija a escolha e a DRE da base continua na tela.",
          },
        ]}
      >
        <Figura id="dre-comparada" />
      </Tarefa>
    </div>
  );
}

export function ParteDeEquilibrio() {
  return (
    <div className="space-y-2">
      <p>
        A aba <strong>Equilíbrio</strong> fica depois da <strong>DRE</strong>, em <strong>Estatísticas</strong>. Ela diz quanto a loja
        precisa vender no mês para cobrir as despesas fixas, quanto falta e quanto vender por dia. É do Gestor (só da loja dele), do
        Gerente geral, do Financeiro e do Dono.
      </p>
      <Chamada tipo="saiba">
        <p>
          Os números são os da <strong>DRE</strong> do mês: despesas fixas, receita líquida e margem de contribuição. O cartão{" "}
          <strong>Ponto de equilíbrio</strong>, da aba <strong>Resultado</strong>, faz uma conta rápida só com as despesas fixas do
          quadro: a aba Equilíbrio usa a DRE inteira e aceita complemento e objetivo.
        </p>
      </Chamada>

      <Subtitulo id="ler">Ler o equilíbrio do mês</Subtitulo>
      <Tarefa
        paraQueServe="Saber quanto precisa vender para não ter prejuízo no mês, quanto já falta e quanto vender por dia comercial."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>Equilíbrio</strong>. Em <strong>Escopo</strong>, escolha <strong>Consolidada</strong>, <strong>Uma empresa</strong> ou <strong>Uma loja</strong>, e em <strong>Mês</strong>, o mês. Sem escolher, vale o mês de hoje.</>,
          <>O quadro <strong>Realizado no mês</strong> traz as despesas fixas, o complemento, a receita líquida e a margem de contribuição do mês.</>,
          <><strong>Receita líquida de equilíbrio</strong> é quanto precisa entrar para a margem cobrir as despesas fixas e o complemento. <strong>Falta vender</strong> é a diferença para o que já foi vendido.</>,
          <>O complemento é um valor a mais para cobrir, que você digita em <strong>Complemento</strong>. Para ver o que precisa vender para um lucro, digite o <strong>Objetivo em R$</strong> ou o <strong>Objetivo em % da receita líquida</strong> e clique em <strong>Calcular</strong>. Com os dois, vale o que pedir mais venda, e a tela diz qual manda.</>,
          <><strong>Dias comerciais restantes</strong> conta os dias da semana comercial até o fim do mês, com hoje, sem os feriados de Configurações. <strong>Precisa vender por dia</strong> é o que falta dividido por esses dias.</>,
        ]}
        problemas={[
          {
            quando: "A tela diz que a margem não comporta o lucro",
            fazer: "O objetivo em porcentagem é igual ou maior que a margem de contribuição: por mais que venda, a conta não fecha. O equilíbrio continua calculado. Diminua o objetivo.",
          },
          {
            quando: "Em vez de um valor aparece “não informado” ou “sem margem no mês”",
            fazer: <>É de propósito: o sistema não escreve R$ 0,00 no lugar do que não sabe. Falta lançar a dedução sobre a venda ou haver venda no mês. Veja <Link className="underline" href={`${B}/configuracoes#resultados`}>Configurações, seção Resultados</Link>.</>,
          },
          {
            quando: "Em vez da venda por dia aparece uma frase",
            fazer: "O mês já terminou ou não restam dias comerciais. Escolha o mês em curso para ver a venda por dia.",
          },
        ]}
      >
        <Figura id="equilibrio-quadro" />
      </Tarefa>
      <Chamada tipo="dica">
        <p>
          O complemento e o objetivo ficam só no endereço da página: nada é gravado. Copie o endereço para mostrar a mesma conta a outra pessoa.
        </p>
      </Chamada>
    </div>
  );
}

export function ParteDeEstoqueACusto() {
  return (
    <div className="space-y-2">
      <p>
        A aba <strong>Estoque</strong> fica depois de <strong>Itens</strong>, em <strong>Estatísticas</strong>. Ela mostra quanto vale o
        estoque a custo, quanto dele se vendeu no período e quantos dias dura. É do Gestor (só da loja dele), do Gerente geral, do Financeiro e do Dono. Para
        contar, perder ou repor, use a parte <Link className="underline" href={`${B}/estoque`}>Estoque</Link>.
      </p>
      <Chamada tipo="saiba">
        <p>
          O estoque é o de <strong>hoje</strong>, a custo médio. As vendas, o CMV e o lucro são do <strong>período</strong> do filtro do
          topo. Por isso, os índices dividem o resultado do período pelo valor do estoque de hoje.
        </p>
        <p>
          As <Link className="underline" href={`${B}/maquinas-usadas#onde-aparece`}>máquinas usadas</Link> ficam fora deste
          quadro: quando alguma foi vendida no período, ele avisa.
        </p>
      </Chamada>

      <Subtitulo id="ler">Ler o estoque a custo</Subtitulo>
      <Tarefa
        paraQueServe="Saber quanto dinheiro está parado no estoque, em que produtos e por quantos dias ele dura."
        passos={[
          <>Abra <strong>Estatísticas</strong> e a aba <strong>Estoque</strong>. O período é o do filtro do topo e a loja é a do botão <strong>Loja</strong>. Quem alcança todas as lojas também escolhe a <strong>Empresa</strong>.</>,
          <>O bloco <strong>Estoque a custo</strong> traz os totais por loja (e por empresa, quando há mais de uma): o valor do estoque, o CMV, o lucro bruto e a contribuição do período, e os três índices sobre o estoque.</>,
          <><strong>CMV sobre o estoque (vezes)</strong> diz quantas vezes o custo vendido cobre o valor do estoque. <strong>Lucro bruto sobre o estoque</strong> e <strong>Contribuição sobre o estoque</strong> são o lucro e a contribuição como porcentagem do valor do estoque.</>,
          <>Embaixo, a tabela <strong>Por produto</strong> traz o estoque, o custo médio, o valor, o CMV, os índices e a <strong>Cobertura (dias)</strong>: em quantos dias o estoque de hoje acaba se as vendas seguirem na média do período. Não é previsão nem sugestão de compra.</>,
          <>No fim, <strong>Sem vendas</strong> lista os produtos com preço na loja e estoque positivo que não venderam nada no período: o estoque, a última venda, os dias sem vender, a última compra, o custo unitário e o <strong>capital parado</strong> (estoque vezes custo). Quem nunca vendeu aparece como <strong>Nunca vendeu</strong>.</>,
        ]}
        problemas={[
          {
            quando: "O valor do produto diz “saldo negativo”",
            fazer: <>O saldo está abaixo de zero, e o valor não entra no total. Conte o produto na parte <Link className="underline" href={`${B}/estoque`}>Estoque</Link> para acertar o saldo.</>,
          },
          {
            quando: "O valor do produto diz “sem custo”",
            fazer: "O produto tem saldo, mas o sistema não sabe o custo. O valor fica fora do total, e o bloco de cima conta quantas linhas ficaram de fora. Lance uma compra ou informe o custo do estoque inicial.",
          },
          {
            quando: "A cobertura diz “sem venda no período”",
            fazer: "O produto não vendeu no período escolhido, então não há média para dividir. Escolha um período maior.",
          },
          {
            quando: "Um índice diz “sem base”",
            fazer: "O valor do estoque é zero ou não existe, e não há porcentagem sobre zero.",
          },
        ]}
      >
        <Figura id="estoque-a-custo" />
      </Tarefa>
    </div>
  );
}
