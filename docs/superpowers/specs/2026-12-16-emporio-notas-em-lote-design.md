# Empório: importar vários XMLs de uma vez (16/12/2026)

Desenho curto. Contexto: a §13 da spec de 14/12
([2026-12-14-emporio-notas-e-saldo-projetado-design.md](2026-12-14-emporio-notas-e-saldo-projetado-design.md)).

## Por que

Em 16/12 o setor que lança as notas da Agromax respondeu às seis perguntas
da §13 (10 áudios, fora do git, em `docs/audios-laiza-16122026/`):

- O gerente da produção recebe a mercadoria e a nota e passa ao escritório.
- Com a nota em mãos, o escritório usa a chave de acesso para baixar o XML e
  faz a entrada por ele. A nota só no papel é rara: compra de uso e consumo
  na cidade e manutenção de carro, com a nota chegando depois por e-mail.
- O volume: mais de 25 notas nesta semana, que estava parada; um CT-e chega
  a ter mais de 40 notas. As sementes vêm sempre dos mesmos fornecedores.
- O que pesa: "a entrada é muito manual". Ela digita item por item, com
  quantidade e preço, no programa que usa hoje, e corrige os dados que esse
  programa puxa errado do XML.

Em produção (lido em 16/12), a Agromax ainda não importou nenhuma nota no
Tibé. A importação de XML do Tibé já lê os itens e aprende o código do
fornecedor; o que falta para o volume dela é enviar muitos arquivos de uma vez.

## Decisões

**Q508 (decisão do usuário em 16/12).** No lugar do caminho B (Q507), vem
o envio de vários XMLs de uma vez. Antes, mostrar ao setor a importação que
já existe. O caminho B fica para os casos raros, se voltarem a pesar.

**Q509 (decisão do usuário em 16/12).** No lote, as notas com assinatura não
oficial (XML baixado de site, como o FSist) são aceitas com **um** botão,
"Aceitar as N não oficiais", e uma confirmação que lista as notas. Cada nota
continua marcada como não oficial, e o Histórico guarda o aceite de cada uma,
com quem aceitou, como hoje (Q499).

**Q510 (decisão do usuário em 16/12, depois do juiz).** O servidor aceita 30
importações por pessoa a cada 10 minutos (`registrarFalha("emporio-nfe", ...)`,
janela fixa que nasce no primeiro envio; todo envio conta, até o que dá certo).
O limite fica. O que passar dele espera numa fila **no painel aberto**: ao
receber `RATE_LIMITED`, o painel aguarda e tenta de novo sozinho até o limite
liberar, mostrando quando tenta; o painel precisa ficar aberto (avisa antes de
fechar) e o Parar vale durante a espera. A fila no servidor, em segundo plano,
foi descartada por ora (exigiria guardar os arquivos, worker e tela de
acompanhamento).

## Abordagens consideradas

| abordagem | troca | escolha |
|---|---|---|
| A tela envia um arquivo por vez para a rota que já existe (`POST /api/v1/emporio/received-invoices`) | Sem regra nova no servidor; as mesmas conferências, Histórico e permissões. A tela espera cada um. | **escolhida** (decisão do desenvolvedor) |
| Rota nova que recebe o lote inteiro | Um pedido só, mas repete no servidor o que a rota de hoje faz e manda vários MB num pedido. | descartada |
| Aceitar um `.zip` com os XMLs | Cômodo se o site entrega em zip. Não se sabe se entrega. | depois, se o setor pedir |

## O desenho

- **Onde:** o botão "Importar XML" de Notas recebidas. O campo aceita vários
  `.xml` (até 100 por vez, 1 MB cada, como hoje).
- **Envio:** um arquivo por vez, em sequência, para a rota de hoje. A tela
  mostra o andamento ("Importando 7 de 25").
- **Resultado:** uma lista, um arquivo por linha:
  - importada, com o link da nota;
  - já existia (`NFE_REPETIDA`), com o link da nota que já está no Tibé;
  - assinatura não oficial, à espera do aceite (`NFE_ASSINATURA_NAO_OFICIAL`);
  - recusada, com a mensagem do servidor (CNPJ de outro destinatário,
    arquivo que não é NF-e, fornecedor arquivado e as demais).
- **Aceite (Q509):** com pelo menos uma não oficial que o servidor disse que
  a pessoa pode aceitar (`pode_aceitar`), aparece "Aceitar as N não
  oficiais". A confirmação lista os nomes dos arquivos. Ao confirmar, a tela
  reenvia só essas, uma por vez, com `aceitar_assinatura_nao_oficial: true`,
  e cada linha passa a importada ou recusada. Quem não pode aceitar vê a
  mensagem do servidor na linha e não vê o botão.
- **Um arquivo só** continua funcionando como hoje: ao importar, a tela vai
  para a nota.
- **Lançar** continua nota por nota (loja, destino, itens), como hoje.
- **Manual:** a página das notas ganha o envio em lote e o aceite de todas.
- **Prova:** roteiro de navegador com XMLs inventados (`scripts/_nfe-de-teste.ts`)
  que envia vários de uma vez com uma repetida, uma de outro destinatário e
  não oficiais; provado nos dois sentidos.

## Fora

- O `.zip`, o CT-e, a nota de serviço (NFS-e) e a nota só no papel (caminho B).
- Lançar várias notas de uma vez.

## O que fica com quem constrói

O visual da lista, o texto exato das mensagens, e o que acontece se a pessoa
fechar o painel no meio do envio (o que já foi enviado fica; a tela avisa
antes de fechar).
