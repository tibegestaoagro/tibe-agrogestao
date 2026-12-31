# Cofre de conhecimento do Tibé

Uma nota por lição. **Esta pasta não carrega em contexto**: o agente busca por
`tipo:` ou `tags:` e lê só a nota que interessa.

## O que mora aqui, e o que não mora

| camada | carrega quando | papel |
|---|---|---|
| `CLAUDE.md` | sempre | invariantes e comando. Prescritivo |
| `.claude/rules/*.md` | ao abrir arquivo da área | o que não quebrar **aqui**. Sempre atual |
| `docs/agents/current-handoff.md` | ao retomar | onde o projeto está **agora**. Volátil |
| `docs/agents/dividas.md` | ao planejar | o que é devido e não está em andamento |
| **`docs/conhecimento/`** | **nunca sozinho** | o que aprendemos, quando e por quê. Buscável por tag, append-only |

**Não guarde aqui** o que já está no código, no git log, no `CLAUDE.md`, numa
regra ou numa spec. Duplicata envelhece e passa a mentir.

Este cofre existe porque o `current-handoff.md` tem teto de 200 linhas
(autoimposto depois de chegar a 1.316), e toda rodada a lição aprendida era
**resumida destrutivamente** para caber, ou caía no despejo cronológico de
`historico/YYYY-MM.md`, de onde não se recupera por assunto.

## Como usar com o Obsidian

Abra a pasta **`docs/`** como vault. Os 66 arquivos que já existem viram grafo
navegável na hora, com backlink e busca, sem migrar nada. O agente não depende
do Obsidian estar aberto: ele lê e escreve os mesmos arquivos direto.

## Como buscar

```
grep -rl "tags:.*rebanho" docs/conhecimento/
grep -rl "^tipo: armadilha" docs/conhecimento/
```

## As notas

| nota | tipo | sobre |
|---|---|---|
| [validação ao vivo acha o que a suíte verde não acha](validacao-viva-acha-o-que-a-suite-verde-nao-acha.md) | licao | os defeitos que passaram por tsc, lint e suíte |
| [a pílula invisível](pilula-invisivel-o-portao-compara-token-nao-uso.md) | armadilha | o portão compara par de token, nunca o uso |
| [o Decimal do Prisma no Client Component](decimal-do-prisma-so-quebra-no-console-do-navegador.md) | armadilha | tsc aprova, a tela renderiza, e só o console acusa |
| [o Zod em inglês nas 71 rotas](zod-em-ingles-nas-71-rotas.md) | licao | infraestrutura pronta e não ligada |
| [o valor certo escrito em outro idioma](o-valor-certo-escrito-em-outro-idioma.md) | licao | "R$ 500.00" com a suíte inteira verde |
| [trava só vale depois de vista falhar](trava-so-vale-depois-de-voce-a-ver-falhar.md) | licao | prove nos dois sentidos |
| [cópia repetida não quer dizer cópia idêntica](copia-repetida-nao-quer-dizer-copia-identica.md) | licao | cinco dos sete stores aceitavam número, dois não |
| [teste que passa antes E depois](teste-que-passa-antes-e-depois-da-correcao-nao-prova-nada.md) | licao | o caso que discrimina é o da ponta que falta |
| [a asserção pode passar com o defeito plantado](assercao-pode-passar-com-o-defeito-plantado.md) | armadilha | quinze dias de atraso davam a mesma data nas duas âncoras |
| [tabela feita por grep mede o nome da variável](tabela-feita-por-grep-mede-o-nome-da-variavel.md) | armadilha | zero no grep quer dizer outro nome, não ausência |
| [somar em vez de gravar tem preço no dia um](somar-em-vez-de-gravar-tem-um-preco-no-dia-um.md) | licao | o backfill arruma o passado, o helper arruma o futuro |
| [fixture de rebanho precisa de situação e dono](fixture-de-rebanho-precisa-de-situacao-e-dono.md) | armadilha | `getPositions` agrupa por quatro campos |
| [o portão mede a relação que lhe deram](portao-mede-a-relacao-que-lhe-deram.md) | licao | três incidentes, o mesmo defeito de categoria |
| [a suíte cega cobra o que o briefing esqueceu](suite-cega-cobra-mais-do-que-o-briefing-mandou.md) | licao | divergência entre duas leituras do contrato |
| [contrato incompleto diverge entre agentes paralelos](contrato-incompleto-diverge-entre-agentes-paralelos.md) | licao | o que uma cabeça só resolve sozinha, duas não |
| [agente só de leitura pode sumir do registro](agente-com-modelo-nao-padrao-pode-nao-registrar.md) | armadilha | corrigida em 10/11: a causa era `: ` sem aspas no description do YAML, não as ferramentas |
| [agentes da mesma onda veem o plantio um do outro](agentes-da-mesma-onda-veem-o-plantio-um-do-outro.md) | armadilha | a onda protege arquivo e commit, não o estado de verificação |
| [ler os .docx do cliente com unzip](ler-docx-do-cliente-sem-ferramenta-extra.md) | referencia | sem Python e sem instalar nada |
| [git checkout descarta o trabalho do agente](git-checkout-descarta-o-trabalho-do-agente.md) | armadilha | na onda, o trabalho de todos vive só no working tree |
| [escrever a lição não impede repeti-la](escrever-a-licao-nao-impede-repeti-la.md) | licao | o mesmo defeito voltou com a nota já escrita |
| [briefing de suíte cega precisa carregar o contrato](briefing-de-suite-cega-precisa-carregar-o-contrato.md) | licao | sem ele, a cegueira vira adivinhação |
| [migrate diff lê o .env, e o .env é produção](migrate-diff-le-o-env-e-o-env-e-producao.md) | armadilha | o fluxo documentado engana quando o local está à frente |
| [campo do ORDEM sem error engole a recusa](campo-no-ordem-sem-error-engole-a-recusa.md) | armadilha | a mensagem nao vai para o rodape: ela morre |
| [Record<string> e onde o enum cresce sem avisar](record-string-e-onde-o-enum-cresce-sem-avisar.md) | armadilha | cinco mapas ficaram para tras sem o tsc reclamar |
| [filtro na busca esconde o defeito que o teste procura](filtro-na-busca-esconde-o-defeito-que-o-teste-procura.md) | licao | busque largo, afirme estreito |
| [next dev + cookie valida o servidor sem navegador](next-dev-mais-cookie-valida-o-servidor-sem-navegador.md) | referencia | o que da para provar por curl, e o que nao da |
| [Turbopack nao cria processo com a maquina cheia](turbopack-nao-cria-processo-quando-a-maquina-esta-cheia.md) | armadilha | 0xc0000142 aponta o CSS e o problema e memoria |
| [a guarda da action atrás do schema não é a recusa que sai](guarda-da-action-atras-do-schema-nao-e-a-recusa-que-sai.md) | armadilha | o `code` que o cliente lê é o do Zod, não o do `fail` |
| [quem pergunta precisa guardar o pedido](quem-pergunta-precisa-guardar-o-pedido.md) | licao | o defeito mora ENTRE duas voltas da conversa |
| [dado herdado inválido trava o caminho novo](dado-herdado-invalido-trava-o-caminho-novo.md) | armadilha | a suíte não vê porque ela cria dado bom |
| [spread condicional no where escapa do tsc](spread-condicional-no-where-escapa-do-tsc.md) | armadilha | relação renomeada deu 500 só com o filtro ligado |
| [a dívida descreve o sintoma, a auditoria acha o irmão](a-divida-descreve-o-sintoma-e-a-auditoria-acha-o-irmao.md) | licao | adiar deslocava a série; a venda do lote não virava negociação |
| [vencimento padrão na data do fato nasce vencido](vencimento-padrao-na-data-do-fato-nasce-vencido.md) | licao | o terceiro módulo a repetir `due_date ?? occurred_at` |
| [confirmar deploy pelo status do commit](confirmar-deploy-pelo-status-do-commit.md) | referencia | esperar a Vercel sem sondar produção |
| [ajustar prompt olhando o relatório inteiro contamina a nota](ajustar-prompt-olhando-o-relatorio-inteiro-contamina-a-nota.md) | licao | a partição guardada vazou, e o modelo saiu de 84,8% para 96,8% nos mesmos casos |
| [prompt antes de modelo](prompt-antes-de-modelo-o-barato-passa-o-caro-erra-igual.md) | licao | os seis modelos erravam igual; ajustar a instrução comprou mais que trocar de modelo |
| [a etapa de domínio decide o que a extração pode responder](a-etapa-de-dominio-decide-o-que-a-extracao-pode-responder.md) | armadilha | domínio errado vira "não entendi", e a culpa parece da intenção |
| [campo homônimo herda a descrição da primeira intenção](campo-homonimo-no-dominio-herda-a-descricao-da-primeira-intencao.md) | armadilha | o relatório voltava sem área em 6 de 6 medições |
| [a nota da avaliação não vê campo a mais](a-nota-da-avaliacao-nao-ve-campo-a-mais.md) | licao | a intenção nova aprovada pela nota marcava compra a prazo como paga em 11 de 12 |
| [a trava de número por extenso precisa da regra de composição](trava-de-numero-por-extenso-precisa-da-regra-de-composicao.md) | armadilha | "cento e vinte, cinquenta de frete" virava 170 |
| [o limite da conta reprova o modelo se você não esperar](limite-da-conta-reprova-o-modelo-se-voce-nao-esperar.md) | armadilha | 99 mensagens em erro de 1 segundo eram 429, não o modelo |
| [zero defeito em cinco rodadas pode ser cegueira do conjunto](zero-defeito-na-suite-pode-ser-cegueira-da-suite.md) | licao | 60 blocos nunca montavam o estado que expunha a gravação indevida |
| [a porta fraca não pode alcançar quem grava sem confirmar](a-porta-fraca-nao-pode-alcancar-quem-grava-sem-confirmar.md) | armadilha | "nem precisei do sal afinal" gravou 2 sacas de sal |
| [a catraca acha no dia em que nasce](catraca-acha-no-dia-em-que-nasce.md) | licao | escrita para o futuro, achou quatro defeitos na primeira execução |
| [índice de lista não sobrevive a dois turnos](indice-de-lista-nao-sobrevive-a-dois-turnos.md) | armadilha | o "1" apontou para outra conta, e o sim quitou R$ 9.000 |
| [declarar a intenção não a torna alcançável](declarar-a-intencao-nao-a-torna-alcancavel.md) | licao | três intenções novas com 44,4%, porque o domínio não as reivindicava |
| [canal construído não é canal que entrega](canal-construido-nao-e-canal-que-entrega.md) | licao | o push existia há meses e tinha zero inscrições: a tela não deixava |
| [coluna gerada no Prisma precisa de dbgenerated](coluna-gerada-no-prisma-precisa-de-dbgenerated.md) | armadilha | o `migrate diff` lê a expressão de geração como `DEFAULT` e pede para derrubá-lo |
| [telefone de teste fora da forma canônica some em silêncio](telefone-de-teste-fora-da-forma-canonica-some-em-silencio.md) | armadilha | a busca normaliza e o gravado não: a m68 falhava um dia em cada dez |
| [estado de produção não se deduz da máquina local](deduzir-producao-pela-maquina-local.md) | armadilha | "o env está replicado" virou uma pendência falsa em seis documentos |
| [a resposta guardada como texto perde o contexto na terceira volta](resposta-guardada-como-texto-perde-o-contexto-na-terceira-volta.md) | armadilha | "dia 30" reabriu "machos ou fêmeas?" depois de "3 novilhas" e "13 a 24 meses" |
| [o roteiro do aparelho confere a produção antes de sair](roteiro-do-aparelho-confere-a-producao-antes.md) | licao | o primeiro passo do leilão testou uma remessa que nunca existiu |
| [o preview da Vercel escreve em produção](o-preview-da-vercel-escreve-em-producao.md) | armadilha | o código de reset do teste foi para o Owner da Da Mata |
| [o npm audit fix --force troca o next-auth por outro pacote](npm-audit-fix-force-troca-o-next-auth-por-outro-pacote.md) | armadilha | a "correção" era um pacote de 2018 com o mesmo nome |
| [o "success" do commit pode ser só o deploy de Preview](o-sucesso-do-commit-pode-ser-so-o-preview.md) | armadilha | a F3a parecia no ar e a produção ainda era a versão anterior |
| [a ausência só prova com o contexto presente](a-ausencia-so-prova-com-o-contexto-presente.md) | licao | "fora da lista, sem o botão" passava porque o botão não aparecia para ninguém |
| [o formulário que carrega o cadastro salvo apaga o que se digitou antes da carga](formulario-que-carrega-o-salvo-apaga-o-que-se-digitou-antes.md) | licao | o CPF digitado no "Completar cadastro" sumia quando a busca respondia |
| [o mês que já tem conta paga não se recalcula: o juiz achou o mesmo buraco três vezes](o-mes-que-ja-tem-conta-paga-nao-se-recalcula.md) | licao | corrigir o caminho apontado e não o estado "já pagou" custou três rodadas do juiz na entrega 4 |
| [o custo médio que parecia errado era a compra carimbada ao meio-dia](o-custo-medio-que-parecia-errado-era-estoque-fantasma.md) | licao | a contagem grava a hora e a compra só o dia: compare `created_at` com `occurred_at` antes de culpar o processo |
| [na Agromax a apresentação é faixa de preço](na-agromax-a-apresentacao-e-faixa-de-preco.md) | decisao | CONSUMIDOR, FRANQUIA e ATACADO no mesmo produto; a regra casa pelo nome |
| [a suíte que importa a rota de token não encerra sozinha](suite-que-importa-a-rota-de-token-nao-encerra-sozinha.md) | armadilha | o Redis do limitador segura o processo; termine com process.exit |
| [a conta do seed acumula o que os cenários deixam](a-conta-do-seed-acumula-o-que-os-cenarios-deixam.md) | armadilha | 23 figuras do manual reprovaram com 46 lojas na conta; conte as linhas antes de abrir o código |
| [a lista que ganha linha que não é pendência contamina a soma da tela](a-lista-que-ganha-linha-que-nao-e-pendencia-contamina-a-soma-da-tela.md) | licao | as conferidas mantidas para o Desfazer entraram no "Total a receber" do rodapé, que a suíte não lia |
| [o carimbo usado como marca quebra com migração que carimba em massa](carimbo-usado-como-marca-quebra-com-migracao-que-carimba-em-massa.md) | armadilha | o `now()` da Q353 apagaria a igualdade com o `created_at` da antecipação e travaria o desfazer |
| [o eh_404 dos roteiros casa o número 404 em qualquer texto](o-eh-404-dos-roteiros-casa-o-numero-404-em-qualquer-texto.md) | armadilha | a venda nº 004043 virou "página não encontrada"; procure "could not be found" |
| [o manual regera toda figura, e a data muda quase todas](o-manual-regera-toda-figura-e-a-data-muda-quase-todas.md) | armadilha | 72 figuras modificadas, 2 com mudança real; devolva as outras e aumente `hd`/`hc` |
| [a lista que corta em silêncio faz o cliente achar que o dado sumiu](a-lista-que-corta-em-silencio-faz-o-cliente-achar-que-o-dado-sumiu.md) | licao | os 247 orçamentos estavam no Neon e a lista parava no 38; pagine com total, `count` no mesmo `where` e desempate por `id` |
| [o Turbopack entra em laço no balcão, e o --webpack não](o-turbopack-entra-em-laco-no-balcao-e-o-webpack-nao.md) | armadilha | 2.692 recargas e nenhuma hidratação no `/emporio/vender`; roteiro com `npx next dev --webpack` |
| [o CI estourou a memória do Node com o projeto maior](o-ci-estourou-a-memoria-do-node-com-o-projeto-maior.md) | armadilha | "heap out of memory" no Type-check e no Build com o tsc local limpo; `NODE_OPTIONS` no job |
| [a transação que passa local cai em produção pela distância até o banco](a-transacao-que-passa-local-cai-em-producao-pela-distancia-ate-o-banco.md) | armadilha | editar venda nunca funcionou em produção: 60 consultas a 120 ms (Vercel EUA, Neon SP) passavam dos 5 s do Prisma |
| [o guarda-bash lê "vercel" como deploy até no nome do arquivo](o-guarda-bash-le-vercel-como-deploy-ate-no-nome-do-arquivo.md) | armadilha | `git add vercel.json` e linha "Vercel:" na mensagem viram deploy; `git add -u` e "Infra:" |
| [apagar dado de cliente se prova pela digital do que fica](apagar-dado-de-cliente-se-prova-pela-digital-do-que-fica.md) | decisao | o md5 do que fica pegou o SET NULL nos orçamentos que a contagem não via; ensaio local, contagem, confirmação, gravação |
| [o teste que monta o dado no banco aprova o que a action nunca grava](o-teste-que-monta-o-dado-no-banco-aprova-o-que-a-action-nunca-grava.md) | licao | o boleto agendado passava na `m128` com `paid_at` futuro criado à mão; a action grava o futuro em `paid_on` |
| [o roteiro que procura pelo texto pega o primeiro da página](o-roteiro-que-procura-pelo-texto-pega-o-primeiro-da-pagina.md) | armadilha | 7 falhas no Desfazer da antecipação eram o "Desfazer" de uma parcela conferida; procure dentro do bloco |
| [o fiado que vira acordo perde a venda de vista](o-fiado-que-vira-acordo-perde-a-venda-de-vista.md) | armadilha | as parcelas do acordo nascem sem `sale_id`; quem pergunta "a venda ainda deve?" só pela venda responde "já pagou" |
| [a suíte e o roteiro no mesmo banco reprovam sem defeito](a-suite-e-o-roteiro-no-mesmo-banco-reprovam-sem-defeito.md) | armadilha | `TransactionWriteConflict` na `m92` e 14 falhas em cascata no roteiro, ambos verdes sozinhos; rode em sequência |
| [o driver pg soma o fuso da máquina ao horário sem fuso](o-driver-pg-soma-o-fuso-da-maquina-ao-horario-sem-fuso.md) | armadilha | a leitura de produção pôs uma venda 3 h depois do deploy e o plano esperou duas vendas; leia `created_at::text` e confira um efeito que discrimine |
| [o cenário com data relativa muda de mês conforme o dia em que roda](o-cenario-com-data-relativa-muda-de-mes-conforme-o-dia-em-que-roda.md) | armadilha | "há 25 dias" falha do dia 26 em diante, e a suíte do Início aprovava o dia em UTC; data pelo calendário e venda entre 0h e 3h |
| [a guarda que supõe o que a leitura ignora abre quando a leitura muda](a-guarda-que-supoe-o-que-a-leitura-ignora-abre-quando-a-leitura-muda.md) | licao | a 6b guardava só despesa, a 7a passou a ler receita; só o juiz da frente inteira viu; guarda e leitura com um predicado só, auditoria por "toca" |
| [o retrato calculado depois do fechamento precisa de marca e prazo](o-retrato-calculado-depois-do-fechamento-precisa-de-marca-e-prazo.md) | decisao | grava pendente, completa depois; abandonado após 2 min é reaberto por quem fecha; repetição espera 3 s porque o 409 puro quebrou o clique duplo |
| [o roteiro que clica no botão não prova o Enter do leitor](o-roteiro-que-clica-no-botao-nao-prova-o-enter-do-leitor.md) | licao | envie pelo Enter via `Input.dispatchKeyEvent`; confere de foco parte de `blur()`, porque o `autoFocus` já satisfaz a conferência |
| [a conferência 19 lê a action pelo prefixo do nome](a-conferencia-19-le-a-acao-pelo-prefixo-do-nome.md) | decisao | leitura com verbo novo reprova como escrita; renomeie para um prefixo de `PREFIXOS_DE_LEITURA`, não afrouxe a lista |
| [o lote feito na tela herda o limite de tentativas da rota](o-lote-feito-na-tela-herda-o-limite-de-tentativas-da-rota.md) | licao | o `registrarFalha` 30/10 min da importação conta até o sucesso; suíte e roteiro com 10 arquivos passaram, só o juiz viu; roteiro encurta só o `setTimeout` exato da fila |
| [aria-live com empty:hidden sai da árvore de acessibilidade](aria-live-com-empty-hidden-sai-da-arvore-de-acessibilidade.md) | armadilha | região viva vazia se esconde com `sr-only`, nunca `hidden`; nenhuma conferência vê, só o leitor de tela |
| [o next dev de teste manda email de verdade quando o .env.local não define o provedor](o-next-dev-de-teste-manda-email-de-verdade-quando-o-env-local-nao-define-o-provedor.md) | armadilha | 12 emails `sent` num roteiro: o Next completa o `.env.local` com o `.env` de produção |
| [o Redis local só tem os índices de 0 a 15, e o cliente só avisa](o-redis-local-so-tem-os-indices-de-0-a-15-e-o-cliente-so-avisa.md) | armadilha | índice 21 vira o 0 com um aviso, e as rodadas paralelas dividem um índice só |
| [trocar a sessão do roteiro com pedido em voo faz a leitura sair com a sessão anterior](trocar-a-sessao-do-roteiro-com-pedido-em-voo-faz-a-leitura-sair-com-a-sessao-anterior.md) | armadilha | 403 lido como lista vazia logo depois de `entrar()`; só aparece com a máquina carregada |

⚠️ **`[[wikilink]]` para nota que não existe reprova o `npm run check`**
(conferência 13). É o que impede esta pasta de virar um cemitério de links
quebrados.
