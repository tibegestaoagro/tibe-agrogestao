import Link from "next/link";
import { BASE_DO_EMPORIO } from "./indice";

const TERMOS: { termo: string; significa: React.ReactNode }[] = [
  { termo: "Lacrado e avulso", significa: "Lacrado é a embalagem fechada, como a saca inteira. Avulso é o que está solto, como o quilo que sobrou de uma saca aberta. O saldo do produto é a soma dos dois." },
  { termo: "Apresentação", significa: "Cada jeito de vender o mesmo produto: a saca fechada, o quilo a granel, o fardo. Cada apresentação tem o seu preço." },
  { termo: "Desconto no total", significa: "O desconto em reais dado na venda ou no orçamento inteiro, e não numa linha só (a linha tem o seu Desconto em %). Segue o limite de desconto da loja e, no papel do cliente, sai numa linha própria, separada do Desconto dos itens." },
  { termo: "PIN de autorização", significa: "Um número de 4 a 6 dígitos que cada gestor (Gestor, Gerente geral e Dono) cadastra em Configurações > Minha senha. Ele o digita no balcão para liberar um desconto acima do limite da loja: a autorização vale 15 minutos, naquela loja, até aquele percentual. Não é a senha de entrada." },
  { termo: "Brinde", significa: "Um item de preço R$ 0,00 que sai junto com uma venda, como uma apresentação BONUS. Aparece como Brinde na venda e no papel. O estoque baixa e o custo entra no custo da venda. Não se vende só brinde, e dar de graça um item que tem preço é desconto de 100%, que pede o PIN." },
  { termo: "Unidade-base e conteúdo", significa: "A unidade-base é como o estoque é contado: saca, fardo, quilo, litro, metro ou unidade. O conteúdo diz quanto cabe em uma saca ou fardo, por exemplo 30 kg." },
  { termo: "Custo médio", significa: "O custo de cada produto na loja, calculado a cada compra, levando em conta o que você pagou antes e o que pagou agora. É com ele que o sistema calcula a margem de cada venda. É o único custo do produto enquanto há estoque. Sem estoque, vale o da última compra (“sem estoque: última compra”); sem compra, o custo de referência." },
  { termo: "Franqueado", significa: <>Quem leva clientes à loja e recebe um crédito pelas vendas. Tem cadastro próprio, separado do fornecedor, e uma conta com créditos, pagamentos e saldo. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/franqueados`}>Franqueados</Link>.</> },
  { termo: "Crédito do franqueado", significa: "O valor que o vendedor digita na venda ou no orçamento. É cobrado a mais do cliente, fica fora do faturamento e entra no saldo do franqueado. O papel do cliente não mostra o crédito: ele vem repartido nos preços dos itens. A venda feita em 15/12/2026, quando a loja pagava o crédito, ficou como foi: nela o crédito é despesa de comissão." },
  { termo: "Vendedor e comissão", significa: <>Quem atendeu a venda, com cadastro próprio, que pode ou não ser um usuário do sistema. Tem um percentual de comissão opcional, aplicado sobre o valor dos itens (já com o desconto, sem o frete). A comissão fica gravada na venda e é despesa da loja. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/vendedores`}>Vendedores</Link>.</> },
  { termo: "Conta PIX", significa: "Uma conta bancária liberada para receber PIX. Tem identificador, banco, CNPJ e favorecido, e vale em todas as lojas, só em lojas escolhidas ou em nenhuma. No balcão, vem marcada a conta PIX da loja, e o caixa confere o favorecido e o CNPJ." },
  { termo: "Granel (fração)", significa: "Uma parte da saca vendida com preço próprio, como o quilo ou 300 g. Para vender fração, o produto deve ser estocado em quilo. A saca vira embalagem fechada e abre sozinha quando a fração é vendida." },
  { termo: "Converter para quilo", significa: "O botão que passa um produto de saca para quilo (ou litro), produto por produto. A prévia mostra o saldo e o custo de cada loja, antes e depois. Não tem volta." },
  { termo: "Embalagem fechada (tamanho)", significa: "A saca lacrada, contada pelo tamanho. Duas apresentações do mesmo tamanho, como Saca 40 kg e ATACADO, são a mesma saca: uma linha no estoque e um campo na contagem. Só o preço muda." },
  { termo: "Custo provisório", significa: "Aparece quando a venda foi feita sem a compra lançada (com o estoque negativo liberado). O sistema usa o último custo médio. Quando a compra entra, a venda antiga não muda." },
  { termo: "Resultado estimado", significa: "Um resultado que depende de custo provisório, custo que falta ou despesa fixa ainda não paga. Ele é uma aproximação, e o aviso “Este resultado é uma estimativa” diz o motivo." },
  { termo: "Vendeu, Pagou", significa: "Despesa que nasce junto com a venda, como comissão, entrega ou embalagem. Ela entra na margem na hora da venda, mas o dinheiro só sai quando você paga." },
  { termo: "Ponto de equilíbrio", significa: "Quanto a loja precisa vender no mês para cobrir as despesas fixas. A tela também diz quanto falta." },
  { termo: "Em trânsito", significa: "Transferência que já saiu da loja de origem e ainda não foi confirmada no destino. A mercadoria não está em nenhuma das duas lojas." },
  { termo: "Aguardando o Gestor", significa: "Transferência que chegou a menos. Nada entra no destino até o Gestor do destino, o Dono ou o Gerente geral resolverem, com um motivo." },
  { termo: "Só da loja", significa: "Quem vê apenas o Meu Empório e o necessário, sem a fazenda e sem o Financeiro. Toda a equipe do Empório é assim: Gerente geral, Gestor, Vendedor e Caixa. Quem precisa da fazenda ganha outra conta, em Configurações > Usuários." },
  { termo: "Caixa (o lugar)", significa: "Uma gaveta de dinheiro da loja, com número: Caixa 1, Caixa 2. Toda loja nasce com o Caixa 1, e o Gestor cria outros em Configurações. O dinheiro em espécie da loja é a soma dos caixas dela; as vendas em PIX, cartão e fiado não entram na gaveta." },
  { termo: "Caixa (a função)", significa: "A pessoa da Equipe que recebe o pagamento no balcão. Vende, recebe fiado, vê as vendas de hoje e opera o caixa: abre, faz sangria e encerra. Não tem chave e não abre estoque, produtos, compras, devolução nem a lista de Orçamentos. Em cada venda, escolhe o vendedor que atendeu." },
  { termo: "Gaveta", significa: "O dinheiro físico de um caixa. Cada caixa é uma gaveta. O sistema calcula quanto deveria ter, e você confere contando." },
  { termo: "Turno", significa: "O tempo entre abrir e encerrar um caixa. Cada caixa tem no máximo um turno aberto. Toda venda, fiado recebido em dinheiro, devolução em dinheiro e despesa paga da gaveta cai num turno aberto. Um turno que passa da meia-noite continua valendo, e o Meu Dia avisa." },
  { termo: "Troco inicial", significa: "O dinheiro que fica na gaveta para começar o turno. É o que o turno anterior deixou. Abrir o caixa é contar esse troco: se não bater, você escreve o motivo." },
  { termo: "Reforço", significa: "Dinheiro que sai de Com a gerência e entra no caixa na abertura, quando falta troco. É opcional. Digite o valor em Reforço da gerência (R$) e ponha o dinheiro na gaveta. Depois conte tudo e digite em Troco contado (R$): o troco do turno anterior mais o reforço." },
  { termo: "Sangria", significa: "Dinheiro tirado do caixa no meio do turno e levado ao gerente ou ao banco (em Para onde vai, a Gerência da loja ou uma conta da empresa). Entra no destino na hora; só na loja que pede confirmação ela fica aguardando. Para passar troco a outro caixa aberto da mesma empresa, escolha Outra gaveta em Para onde vai. A sangria errada se desfaz no botão Desfazer, com o turno aberto, desde que ninguém tenha confirmado o recebimento." },
  { termo: "Malote", significa: "O dinheiro separado no encerramento para ir ao gerente, junto com o relatório do turno. O que sobra do contado fica na gaveta como troco do próximo turno." },
  { termo: "Com a gerência", significa: "O dinheiro que o gerente da loja já recebeu e confirmou. De lá ele vai ao banco pela transferência, volta a um caixa como reforço ou paga conta, em A pagar." },
  { termo: "Aguardando o gerente", significa: "Sangria ou malote que saiu do caixa e ainda não foi confirmado, só na loja com Pedir confirmação de quem recebe o dinheiro marcado. O Gestor da loja, o Gerente geral, o Dono ou o Financeiro confirmam o valor recebido em Caixa (na sangria para uma conta bancária, o saldo da conta sobe nessa hora). Se o recebido for diferente, a diferença fica registrada." },
  { termo: "Orçamento", significa: <>Uma promessa de preço para o cliente levar no papel. Não tira do estoque, não reserva mercadoria e não recebe dinheiro. Fica aberto, vencido ou faturado. Fatura uma vez só. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/orcamento`}>Orçamento</Link>.</> },
  { termo: "Validade", significa: <>Até quando vale o preço do orçamento: até o fim do dia que aparece em Válido até. A conta começa com 7 dias, e o Dono muda em <Link className="underline" href={`${BASE_DO_EMPORIO}/configuracoes`}>Configurações</Link>. Vencido, o orçamento ainda fatura, pelo preço de hoje.</> },
  { termo: "Consumidor final", significa: "O cliente de quem não quer se identificar. Serve para venda à vista e para orçamento. Não compra fiado e não paga em cheque. É fixo: não se edita nem se arquiva." },
  { termo: "Vendedor da venda", significa: "Quem atendeu o cliente. Pode ser outra pessoa, diferente de quem registrou a venda. A tela da venda mostra os dois: Vendedor e, quando é outra pessoa, Registrada por. No orçamento faturado, o vendedor é o do orçamento. É ele que conta nos relatórios de Estatísticas." },
  { termo: "Chave", significa: "Uma permissão extra do Vendedor e do Administrativo, que vem desligada. O Dono ou o Gerente geral liga na Equipe." },
  { termo: "Loja do topo", significa: <>O seletor de loja no alto do Meu Empório. Escolhida uma loja, as telas em que ele vale mostram só ela; em Todas, mostram as lojas que você alcança, somadas. Vale em Início, Vendas, Orçamentos, Fiado, Estoque, Compras, Transferências, Hoje, A receber, A pagar, Estatísticas e Histórico. Só aparece para quem tem mais de uma loja. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/primeiros-passos`}>Primeiros passos</Link>.</> },
  { termo: "Conferir com o banco", significa: <>O botão do extrato de uma conta bancária, em Financeiro &gt; Caixa, na aba Contas, na seção Saldo de cada lugar. Compare a linha com o extrato do banco e clique: ela fica marcada como conferida, e <strong>Desfazer a conferência</strong> tira a marca. Só quem cuida do dinheiro vê o botão. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/dinheiro#conferir-com-o-banco`}>Financeiro</Link>.</> },
  { termo: "Centro de custo e subcentro", significa: <>Onde uma despesa (ou receita) é classificada, para o resultado saber de que gasto se trata. Os centros formam uma árvore, em Financeiro &gt; Centros de custo, e só o subcentro do último nível recebe lançamentos. O código de cada um é criado pelo sistema e não muda. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/centros-de-custo`}>Centros de custo</Link>.</> },
  { termo: "A classificar", significa: <>O subcentro do sistema que guarda a despesa que ainda não tem lugar certo: a que existia antes dos centros de custo e a que foi lançada sem escolha (na despesa fixa e no Vendeu, Pagou). Ela vale no resultado, e quem cuida do dinheiro a tira dali com o botão <strong>Reclassificar</strong>, em Financeiro &gt; A pagar.</> },
  { termo: "Empresa", significa: <>O CNPJ dono das lojas e das contas bancárias, cadastrado em Configurações &gt; Empresas pelo Dono ou pelo Gerente geral. O campo Empresa só aparece nas lojas e nas contas quando há mais de uma empresa ativa. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/configuracoes#empresas`}>Configurações</Link>.</> },
];

export function ParteDeGlossario() {
  return (
    <dl className="divide-y divide-borda rounded-lg border border-borda bg-superficie">
      {TERMOS.map((t) => (
        <div key={t.termo} className="p-4">
          <dt className="font-semibold text-texto">{t.termo}</dt>
          <dd className="mt-1 text-texto-secundario">{t.significa}</dd>
        </div>
      ))}
    </dl>
  );
}

const PERGUNTAS: { pergunta: string; resposta: React.ReactNode }[] = [
  {
    pergunta: "Uma venda, compra ou orçamento antigo sumiu da lista",
    resposta: "Não sumiu: as listas vêm em páginas. Embaixo, “Mostrando 1 a 20 de 230” diz quantos há, e os números levam às outras páginas. Em Vendas, Compras, Transferências, Orçamentos, Produtos e Estoque (aba Tudo) dá para escolher 20, 40, 80 ou 100 por página e, em algumas, trocar a ordem para Mais antigos primeiro. A busca e os filtros também acham o antigo. No Caixa, na ficha do produto e no A receber, cada lista tem as próprias páginas.",
  },
  {
    pergunta: "Por que a venda de saca fechada foi recusada?",
    resposta: "Porque não há saca lacrada no estoque. O sistema não deixa vender uma embalagem fechada que não existe. Faça a contagem do estoque, lance a compra que faltou, ou venda a granel.",
  },
  {
    pergunta: "O sistema diz que 1 kg não divide a saca",
    resposta: <>A frase é “Esse produto conta o estoque em sacas, e 1 kg não divide a saca de 15 kg em partes exatas. Para vender a granel, converta o produto para quilo.” Com o estoque em sacas, 1 kg de 30 kg dá 0,0333 saca, e o sistema guarda só três casas depois da vírgula. A saída é <strong>Converter para quilo</strong>, no produto: o saldo e o custo passam para o quilo, e qualquer fração (300 g, 1 kg) passa a valer. Veja <Link className="underline" href={`${BASE_DO_EMPORIO}/produtos`}>Cadastrar produto</Link>.</>,
  },
  {
    pergunta: "O produto mudou de unidade agora",
    resposta: "Alguém converteu o produto de saca para quilo enquanto a sua tela estava aberta. A tela velha ainda mostra a unidade antiga. Abra o produto de novo, confira o saldo no quilo e refaça a operação.",
  },
  {
    pergunta: "O sistema pede para escolher a conta do PIX",
    resposta: "A loja não tem conta de PIX padrão e há mais de uma conta liberada para ela, então o sistema não adivinha. No campo Conta do PIX, escolha a conta onde o cliente pagou. Se a lista vem vazia, nenhuma conta está liberada para a loja: o Dono libera em Caixa, na conta bancária, em Disponível para PIX em.",
  },
  {
    pergunta: "Por que o crédito do franqueado não aparece no papel do cliente?",
    resposta: "O crédito é interno. No papel, ele vem repartido nos preços dos itens, para a soma bater com o que o cliente paga. Ele aparece só nas telas da venda e nos relatórios.",
  },
  {
    pergunta: "Por que o saldo do franqueado ficou negativo?",
    resposta: "A venda que gerou o crédito foi cancelada ou editada depois de o crédito ser pago. O pagamento não volta sozinho, então o saldo mostra o que o franqueado recebeu a mais.",
  },
  {
    pergunta: "Por que o Vendedor não vê Hoje, A receber, A pagar nem Estatísticas?",
    resposta: "Quem é só da loja vê apenas o Meu Empório e o necessário. Do grupo Financeiro, o Vendedor e o Caixa abrem só o Caixa. Hoje, A receber e Aprovações são do Dono, do Gerente geral e de quem cuida do dinheiro. A pagar, Estatísticas (com o resultado) e Histórico abrem também para o Gestor da loja.",
  },
  {
    pergunta: "O que acontece quando a transferência chega a menos?",
    resposta: "Ela fica aguardando o Gestor, e nada entra no estoque do destino. O Gestor do destino, o Dono ou o Gerente geral escolhem: perda no caminho, não foi enviada ou conferir depois. O motivo é obrigatório.",
  },
  {
    pergunta: "E se chegar mais do que foi enviado?",
    resposta: "O sistema recusa. Aceitar sobra esconderia um erro de envio. Confira a quantidade com a outra loja.",
  },
  {
    pergunta: "Por que a venda ficou com custo provisório?",
    resposta: "O produto foi vendido sem a compra lançada, com o estoque negativo liberado. O sistema usa o último custo médio como estimativa. Quando a compra entrar, a venda antiga não muda, e o resultado dela fica marcado como estimado.",
  },
  {
    pergunta: "Como dar mais permissão ao Vendedor?",
    resposta: <>Na <Link className="underline" href={`${BASE_DO_EMPORIO}/equipe`}>Equipe</Link>, o Dono ou o Gerente geral ligam as chaves dele: devolver e trocar, lançar compra, contagem, perda, estoque inicial, produção, depositar cheque, cadastrar produto e <strong>Registrar uso de material</strong> (para o material de uso e consumo). Todas vêm desmarcadas. Cancelar venda e dar desconto acima do limite não têm chave: o desconto acima do limite o Vendedor pede a um gestor, que digita o PIN dele; para cancelar, promova a Gestor.</>,
  },
  {
    pergunta: "Por que o PIX foi recusado?",
    resposta: "Nenhuma conta bancária está liberada para receber PIX naquela loja. O Dono cadastra ou libera a conta em Caixa (Disponível para PIX em) e define a conta PIX da loja. Se a loja tem várias contas e nenhuma padrão, o caso é outro: veja “O sistema pede para escolher a conta do PIX”.",
  },
  {
    pergunta: "Por que o cartão foi recusado?",
    resposta: "A forma de pagamento escolhida está desligada, arquivada, não vale nesta loja, não aceita parcelado ou não tem taxa para aquele número de parcelas. Sem a taxa, a margem sairia errada. O Dono ou o Financeiro acerta em Configurações, em Formas de pagamento.",
  },
  {
    pergunta: "Por que não consigo vender fiado?",
    resposta: "Fiado precisa de cliente cadastrado, porque sem nome ninguém sabe quem deve. O balcão começa no Consumidor final: clique em Trocar, escolha o cliente ou cadastre na janela, em Não achou? Cadastrar novo.",
  },
  {
    pergunta: "Por que o fiado ou o cheque foi recusado com o Consumidor final?",
    resposta: <>A frase é “Fiado precisa do cliente de verdade, não do Consumidor final.” ou “Cheque precisa do cliente de verdade, não do Consumidor final.” O Consumidor final não tem nome nem documento, e ninguém saberia de quem cobrar. Clique em <strong>Trocar</strong>, no campo <strong>Cliente</strong>, e escolha o cliente de verdade. Se ele ainda não existe, clique em <strong>Não achou? Cadastrar novo</strong>, na janela.</>,
  },
  {
    pergunta: "O sistema pede para escolher o cliente. E se ele não quiser se identificar?",
    resposta: <>Toda venda tem cliente, e a frase é “Escolha o cliente da venda.” O balcão já começa com o <strong>Consumidor final</strong>, para quem não quer se identificar, e ele fica sempre no alto da janela de escolha. Para outro cliente, clique em <strong>Trocar</strong> (F4). Para cadastrar alguém na hora, clique em <strong>Não achou? Cadastrar novo</strong>, na janela. Na pessoa física, bastam o nome e o telefone. Na pessoa jurídica, também o CNPJ e o endereço principal.</>,
  },
  {
    pergunta: "O que é o aviso “Cadastro incompleto” embaixo do cliente?",
    resposta: <>Faltam dados daquele cliente: o tipo (pessoa física ou jurídica) ou o telefone; na pessoa jurídica, também o CNPJ ou o endereço principal. Acontece com cliente antigo, cadastrado antes dessa regra. A venda passa assim mesmo. O orçamento não passa: a frase começa com “Complete o cadastro do cliente antes de salvar o orçamento.” e diz o que falta, por exemplo “Informe o telefone.” Clique em <strong>Completar cadastro</strong>, preencha e clique em <strong>Salvar cadastro</strong>.</>,
  },
  {
    pergunta: "Por que a venda parou dizendo que o caixa está fechado?",
    resposta: <>Toda venda cai num caixa aberto, em qualquer forma de pagamento. A frase é “Nenhum caixa aberto nesta loja. Abra o caixa com o troco inicial para vender.” Na faixa do caixa, no alto do balcão, clique em <strong>Abrir o caixa</strong> (se houver mais de um caixa fechado, escolha antes qual abrir), conte o troco e confirme. A venda continua com os mesmos itens. Se a loja tem mais de um caixa aberto, a frase é “Há mais de um caixa aberto. Escolha o caixa.”: escolha em qual caixa a venda cai.</>,
  },
  {
    pergunta: "Quem é o vendedor da venda no balcão do Caixa?",
    resposta: <>Quem tem a função Caixa registra a venda, mas não é o vendedor, e o campo é opcional. Ele pode escolher quem atendeu o cliente, na fileira de botões do <strong>Vendedor</strong> (clique no nome, ou F8 e o número; o 0 é Sem vendedor). A escolha volta vazia na venda seguinte, de propósito: o nome de um atendimento não passa para o outro. Se a frase for “Escolha um vendedor da lista.”, o vendedor escolhido foi arquivado ou não existe mais. Escolha outro, ou deixe Sem vendedor.</>,
  },
  {
    pergunta: "Por que o orçamento não salva?",
    resposta: <>Faltou o cliente: “Escolha o cliente do orçamento. Quem não quer se identificar entra como Consumidor final.” O balcão já traz o <strong>Consumidor final</strong>, que vale para o orçamento; para outro cliente, clique em <strong>Trocar</strong>. Se o cliente aparece com Cadastro incompleto, complete o cadastro antes: veja a pergunta do aviso “Cadastro incompleto”.</>,
  },
  {
    pergunta: "O cliente não quer dar o CPF, mas quer entrega. O que eu faço?",
    resposta: <>Para entrega, a pessoa física precisa do CPF no cadastro: a frase é “Para entrega, informe o CPF do cliente.” Sem o CPF, o pedido não sai marcado para entrega. Peça o CPF e clique em <strong>Completar cadastro</strong>, embaixo do cliente. Se o cliente não quer dar o CPF, o pedido é retirada no balcão: desmarque <strong>Pedido para entrega</strong>. O Consumidor final também não vale para entrega.</>,
  },
  {
    pergunta: "Posso mudar o endereço depois de fechar a venda?",
    resposta: <>Pode, em qualquer função do Empório, nas vendas da sua loja (o Dono e o Gerente geral, em todas). Abra a venda, e na seção <strong>Pedido para entrega</strong> clique em <strong>Mudar</strong>. Estoque, caixa e Financeiro não mudam, e o Histórico guarda quem mudou. Venda cancelada ou trocada não se muda. O Caixa só muda venda de hoje.</>,
  },
  {
    pergunta: "Por que o romaneio não tem preço?",
    resposta: "Porque ele passa pelas mãos de quem separa e de quem entrega, e essas pessoas não precisam do valor. O romaneio traz o cliente, o endereço, os itens com a quantidade, uma caixinha para marcar cada linha e as assinaturas de quem separou, conferiu e recebeu. O preço está no papel da venda.",
  },
  {
    pergunta: "Onde estão os clientes e os fornecedores da loja? Não aparecem em Contatos.",
    resposta: <>Ficam dentro do Meu Empório, em <Link className="underline" href={`${BASE_DO_EMPORIO}/clientes`}>Clientes</Link> e <Link className="underline" href={`${BASE_DO_EMPORIO}/fornecedores`}>Fornecedores</Link>. Contatos é da fazenda: quem compra gado ou presta serviço. Os dois cadastros não se misturam.</>,
  },
  {
    pergunta: "O orçamento venceu. Ainda dá para faturar?",
    resposta: <>Dá. Ao carregar o orçamento, a tela avisa com a data dele, por exemplo “Orçamento vencido em 28/10/2026: vale o preço de hoje.” Dentro da validade, a venda mantém o preço e o desconto orçados. Vencido, vale o preço de hoje do cadastro.</>,
  },
  {
    pergunta: "Por que diz que o orçamento já foi faturado?",
    resposta: "Um orçamento vira venda uma vez só. A frase é “Este orçamento já foi faturado na venda nº” e o número da venda. Abra essa venda em Vendas. Se aquela venda for cancelada, o orçamento volta a ficar aberto e pode ser faturado de novo.",
  },
  {
    pergunta: "Por que o desconto foi recusado ao faturar um orçamento?",
    resposta: "O desconto que o orçamento já deu conta na venda. O limite da loja vale sobre o desconto total da venda, somando todos os itens. Por isso o desconto novo, somado ao do orçamento, não pode passar do limite. A frase é “O desconto de 12% passa do limite de 10% desta loja. Peça ao gestor da loja.”, com os números da venda. Se um gestor autorizou um desconto maior no orçamento, ele continua valendo, desde que nenhum item do orçamento saia abaixo do preço que ele garantiu e nenhum item novo saia abaixo do preço da loja. Fora disso, o desconto acima do limite pede a autorização de um gestor, com o PIN dele (Pedir autorização do gestor).",
  },
  {
    pergunta: "Por que o desconto foi recusado?",
    resposta: "Passou do limite de desconto da loja. Acima dele, o desconto precisa de um gestor: clique em Pedir autorização do gestor, escolha o gestor, e ele digita o PIN dele. A autorização vale 15 minutos, naquela loja, até aquele percentual, e o sistema grava quem autorizou. Quem é gestor da loja não precisa de PIN.",
  },
  {
    pergunta: "Por que diz “PIN incorreto” ou “Muitas tentativas”?",
    resposta: "“PIN incorreto.” quer dizer que o PIN digitado não é o do gestor escolhido: confira com ele. Depois de cinco PINs errados, vem “Muitas tentativas. Tente de novo em 15 minutos.”: as tentativas daquele gestor ficam travadas por esse tempo, e outro gestor da loja pode autorizar. Se o gestor esqueceu o PIN, o Dono ou o Gerente geral usam Apagar PIN na Equipe, e ele cadastra outro em Configurações > Minha senha.",
  },
  {
    pergunta: "Por que diz “Cadastre o preço ... nesta loja antes de vender”?",
    resposta: "O preço de cada item já vem preenchido com o da tabela da loja, e o vendedor só pode subi-lo (acréscimo). Para vender por menos, usa o desconto. Esse produto não tem preço nesta loja, então não vende. O Gestor ou o Dono cadastra em Preço por loja, no produto.",
  },
  {
    pergunta: "Por que a venda só de brinde não passa?",
    resposta: "Um brinde acompanha uma venda: é o item de preço R$ 0,00 que sai junto com a compra de outro. Junte ao menos um item com preço. Dar de graça um item que tem preço não é brinde, é desconto de 100%, e pede o PIN do gestor.",
  },
  {
    pergunta: "Por que não consigo cancelar uma venda?",
    resposta: "Cancelar é do Gestor e do Dono. E, se a venda teve cheque que já foi depositado, compensado ou repassado a um fornecedor, o cancelamento é recusado até você resolver o cheque. Uma devolução parcial continua possível.",
  },
  {
    pergunta: "O preço mudou sozinho depois que o custo subiu?",
    resposta: "Nunca. O preço cadastrado só muda quando alguém o troca. A coluna Sugerido já faz a conta com o custo novo (um custo só: o médio, ou a última compra quando não há estoque), e você decide se muda o preço.",
  },
  {
    pergunta: "Por que o resultado da loja está marcado como estimado?",
    resposta: "Algum custo está provisório ou falta, ou uma despesa fixa ainda não foi paga. Lance a compra ou o custo que falta, e o selo sai.",
  },
  {
    pergunta: "Por que o Meu Dia me avisa do caixa?",
    resposta: "Por um de dois motivos. O primeiro aparece como “Caixa 1 da Loja Centro aberto desde 04/11”: o turno começou num dia anterior e não foi encerrado. Quem abriu ou o Gestor da loja encerra. O segundo aparece como “R$ 500,00 aguardando o gerente na Loja Centro”: uma sangria ou um malote que ninguém confirmou em Caixa (só acontece na loja que pede confirmação). Esse aviso vai só para quem pode confirmar: o Gestor da loja, o Gerente geral, o Dono e o Financeiro.",
  },
  {
    pergunta: "Ao adicionar uma conta, o sistema diz “Escolha o subcentro.”",
    resposta: <>A conta avulsa exige o subcentro, porque é ele que diz onde a despesa cai no resultado. Toque no campo <strong>Subcentro</strong> e escolha um (busque pelo nome). Se o que você precisa não existe, quem cuida do dinheiro cria um em <Link className="underline" href={`${BASE_DO_EMPORIO}/centros-de-custo#subcentro`}>Centros de custo</Link>.</>,
  },
];

export function ParteDePerguntas() {
  return (
    <div className="space-y-2">
      {PERGUNTAS.map((p) => (
        <details key={p.pergunta} className="group rounded-lg border border-borda bg-superficie print:break-inside-avoid">
          <summary className="cursor-pointer px-4 py-3 font-medium text-texto">{p.pergunta}</summary>
          <div className="border-t border-borda px-4 py-3 text-texto-secundario">{p.resposta}</div>
        </details>
      ))}
    </div>
  );
}
