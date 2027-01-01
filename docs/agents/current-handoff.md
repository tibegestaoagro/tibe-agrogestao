# Handoff do Tibé (continuidade entre dispositivos)

Memória operacional curta e versionada. O trabalho acontece em duas máquinas
(desktop e notebook), e este arquivo é o que permite pausar numa e retomar na
outra. Leia depois do `CLAUDE.md`.

## Protocolo de manutenção

- Atualize ao encerrar cada rodada significativa.
- Só fatos verificados, nunca plano tratado como concluído.
- Registre: estado, escopo entregue, validações, commit, deploy, pendências e
  próximo passo.
- Substitua a seção "Estado atual" a cada rodada. Em "Últimas rodadas", mantenha
  cinco linhas, uma por rodada. O que passar disso vai para
  `docs/agents/historico/`.
- Nada de segredo, credencial, transcrição de conversa ou detalhe que já esteja
  claro na spec, no código ou no commit.
- Merge na `main`, push para a `main` e deploy exigem aprovação explícita do
  usuário, a cada vez (trava em `.claude/hooks/guarda-bash.mjs`).

⚠️ Teto de 200 linhas. Este arquivo já chegou a 1.316 (arquivado em 02/09) e a
904 (07/11). Se passar do teto, arquive antes, em `historico/<ano-mês>.md`.

## Estado atual

Atualizado em 2027-01-01. Tudo o que foi pedido até 28/12 e os planos de 29/12 (com produto por loja e segmento) estão em produção. O detalhe de cada entrega (commits, juiz,
suítes, roteiros, olho humano) está em [historico/2026-12.md](historico/2026-12.md), e só se lê quando a tarefa pedir.

### Agora: o plano da reunião de 29/12 está pronto na branch, à espera dos quatro passos da publicação

`main` publicada em `4948747e`, em produção desde 31/12 18h42 (os quatro passos autorizados na conversa: ensaio da migração com ROLLBACK, migração no Neon, merge e push; deploy de Production com sucesso; `/docs/api` público já lista `POST /api/v1/emporio/received-invoices/manual-service`). O usuário respondeu em 31/12 a todas as decisões pendentes e pediu tudo implementado antes de 04/01 ("04/01 tem que estar o mais próximo do ideal"). Desenho: `specs/2026-12-31-emporio-decisoes-31-12-design.md` (Q669 a Q693), em três planos, os três publicados. O detalhe de cada um está no [historico/2026-12.md](historico/2026-12.md).

- **Planos B e C, publicados juntos (`4948747e`):** B são as regras de dinheiro (teto pelo total que sai, pedido de gaveta que vence com o caixa, Q693, margem com comissão, quadro igual à DRE, OFX em mês fechado, recálculo que respeita o cancelamento, devedor sem cadastro na cobrança); C é a maquininha com conta de recebimento, a troca da cópia pelo XML original, a NFS-e bipada que abre formulário e o acordo desfeito com detalhe (uma migração, duas colunas nulas). O que ficou para depois: dívidas 5.85 (B) e 5.86 (C), cada uma com um bloco "Para o usuário decidir", já apresentado a ele em 31/12 e ainda sem resposta. **Não provado:** aparelho real, tema escuro, o QR Code real da NFS-e (falta uma amostra da Agromax) e o uso em produção com login. As três branches das decisões foram apagadas em 31/12, com autorização. **Pronto na branch `emporio-reuniao-29-12`, à espera da publicação:** o plano da reunião de 29/12 (`specs/2026-12-31-emporio-reuniao-29-12-design.md`, Q694 a Q703; `plans/2026-12-31-emporio-reuniao-29-12.md`, 18 tarefas). Entrega: grupo "Financeiro" no menu; sangria que entra na hora, com a chave de confirmação por loja (nasce desligada); "Passar para outra gaveta" virou destino da sangria; botão Desfazer (a sangria já confirmada por alguém não se desfaz, decisão da execução); o Caixa abre numa loja, com loja principal em Configurações e "Todas as lojas" como escolha; "Lojas desta conta" no cadastro da conta bancária, e a projeção por loja segue a conta marcada só para ela (a 2.47 saiu); cadastro de categorias de produto; editar o cliente de dentro da venda e do orçamento. Uma migração só aditiva (`20261231150000_emporio_reuniao_29_12`: uma tabela e cinco colunas), aplicada só no Docker. Conferido em 01/01: juiz independente aprovado com ressalvas, todas consertadas e revistas; `tsc`, `lint`, `check`, `test:drift` e `textos-defasados` limpos; roteiros do Caixa, de categorias e do cliente editado verdes, com prova nos dois sentidos; figuras do Manual refeitas. Suíte inteira (302) verde em 01/01 às 06h21, depois de cinco consertos de suíte (duas desta entrega, três que não valiam no dia 1 do mês). Rodada completa dos roteiros em pistas (108, até 06h08): 104 verdes; dos quatro reprovados, três tinham o conserto no roteiro ou no cenário e ficaram verdes um a um, e o `emporio-informacao-amarrada` reprova de 01 a 03 de cada mês sem defeito (não mexido). **Falta, com autorização na conversa a cada passo:** ensaio da migração em produção com ROLLBACK (script pronto no scratchpad do desktop, provado em banco local), migração no Neon, merge e push. No dia do deploy as 8 lojas passam a entrar a sangria na hora; a loja que precisar da confirmação liga a chave no cadastro dela. O que ficou para depois e os pontos para o usuário decidir estão na dívida 5.87. O registro de progresso fica na pasta `.superpowers/`, só no desktop. **Depois:** o desenho do tipo de produto; a onda 2 (arrumação interna, testes, roteiros e Manual); os 134 itens que pedem desenho; a mensagem para a Laiza (41 itens) e a lista de olho humano (41). Olho humano do plano A: celular de verdade, tema escuro e a equipe da loja entrando com cada função.
- **Num rollback:** o código antigo funciona com `EmporioProductStore`, `EmporioSegment` e `EmporioProductSegment`; não apague as tabelas.
- **Branch `roteiros-em-pistas`, só no desktop:** comando novo `navegador:pistas` (pedido do usuário depois de roteiros reprovados sem
  defeito). Usado em três fechos; só sobe depois de uma pendência do usuário, combinada na conversa de 29/12.
- **Do usuário ou da Laiza:** trocar a função das pessoas para Administrativo na Equipe (antes de um rollback, desfazer), e decidir
  sobre nomes de pessoas da cliente em documento público. **Olho humano:** celular real, tema escuro, impressão e o push do Financeiro.

### Material de 29/12 ainda sem desenho

Áudios e reunião entregues pelo usuário em 29/12 (pasta de ajustes do dia, fora do git). A reunião de 29/12 já tem desenho e código (ver Agora); o resto não tem desenho. **Decisão do usuário em 31/12:** depois de publicar os planos B e C, desenhar a reunião de 29/12 e o tipo de produto da Entrega B de 28/12 ("esse aqui acho importante"); a avaliação de compra de máquina fica para tratar em 01/01.

- **Avaliação de compra de máquina, respostas de 1 a 5:** as peças somam ao custo; por agora só o preço de custo (o
  de venda fica para depois); pintura e mão de obra entram na conta; a lista de peças é aberta e cresce (pneus,
  paralamas, capôs, radiador, volante, teto); o valor de cada peça não é fixo e vira histórico por marca, modelo e
  ano. E existe produto que não se vende e mesmo assim soma estoque (peça de reforma). Pede desenho e plano próprios.
- **Reunião de 29/12 (Caixa e Vender):** desenhada e implementada (ver Agora). Um erro visto na tela do usuário aos 11
  minutos não aparece na gravação: não identificado.
- **UX do Empório (frente futura, depois das ondas planejadas):** o Empório como sistema destacado do Tibé, com menos
  rolagem e dados em guias, como pastas (referência: um print de abas sobre um cartão de lista).

### Reunião de 28/12: Entrega A em produção (`0c95f603`)

Desenho `specs/2026-12-28-emporio-ajustes-28-12-design.md` (Q592 a Q614); dívida 5.76. **Falta:** o usuário ou a Laiza
criar o Igor como Fiscal na Equipe. Entrega B: tipo de produto (o produto por loja saiu dela, ver Agora); orçamentos reais viram histórico de
venda, sem dinheiro nem estoque. A limpeza da conta (ficam clientes, orçamentos e produtos) só depois de o usuário
fechar com a Agromax o que fica. Uso de verdade em 04/01; pronto até 30/12.

### Entregas recentes, todas em produção

| data | entrega | desenho (`docs/superpowers/specs/`) | dívida |
|---|---|---|---|
| 31/12 | Decisões de 31/12, planos B e C: regras de dinheiro, maquininha com conta, XML original e NFS-e digitada (Q678 a Q693, `4948747e`) | `2026-12-31-emporio-decisoes-31-12-design.md` | 5.85, 5.86 |
| 31/12 | Decisões de 31/12, plano A: quem vê o quê e textos (Q669 a Q677, `feafd43c`) | `2026-12-31-emporio-decisoes-31-12-design.md` | 5.84 |
| 31/12 | Dívidas do Empório, faxina e onda 1 (Q661 a Q668, `72e2cd56`) | `2026-12-30-emporio-dividas-onda-1-design.md` | 5.83 |
| 30/12 | Nota impressa em Compras e quatro dívidas (Q653 a Q660, `79212624`) | `2026-12-30-emporio-nota-manual-design.md` | 5.82 |
| 30/12 | A pagar: o corte conta linhas (Q649 a Q652, `57a0c755`) | `2026-12-30-emporio-a-pagar-por-linha-design.md` | 5.81 |
| 30/12, 29/12 | Segmento do produto (Q632 a Q637, `c3c05bd9`); produto por loja (Q638 a Q648, `c40a3537`) | `2026-12-29-emporio-ajustes-29-12-design.md`, seção 10; `2026-12-29-emporio-produto-por-loja-design.md` | 5.80, 5.79 |
| 29/12 | Função Administrativo (Q624 a Q631, `ffdb256b`); busca, Fiado, cheques e troca (Q615 a Q623, `55091238`) | `2026-12-29-emporio-ajustes-29-12-design.md` | 5.77, 5.78 |

**Não provado em produção (pede login):** importar e lançar a NFS-e real; pagar pela gerência; envio de foto de máquina
e a miniatura (`?size=thumb` deve responder `image/webp`); câmera e HEIC em aparelho; o CT-e real da cliente.

### Esperando a Agromax

Mensagem única enviada pelo usuário à Laiza e ao Max em 28/12, com 18 itens:

- **1 a 9, respondidas em 29/12.** As da avaliação de compra de máquina estão em "Material de 29/12"; as dos
  segmentos e da troca sem dinheiro na gaveta, no desenho de 29/12. O nome é Max, não Marc.
- **Testes (10 a 13):** NFS-e, CT-e, Claudia pagar pela gerência, prévia do fechamento de novembro sem confirmar.
- **Envios (14 a 18):** CNPJ da empresa, XML da Freios Turbo e da Tracbel 458084, IE da loja "MG" (AGROMAX TRATORES), XML
  de NFS-e de prefeitura, número novo do agente.

De antes, ainda sem retorno: a árvore de centros de custo refeita em 21/12; a IE das demais lojas; o percentual dos
vendedores; a nota só no papel pela chave (caminho B, Q507, §13 da spec de 14/12); 2 ou 3 XMLs reais e a lista de insumos.

### Pendências do usuário no Empório

- Responder aos blocos "Para o usuário decidir" das dívidas 5.85, 5.86 e 5.87.
- CNPJs reais na spec do Documento Mestre, pública desde 01/12: decidir.
- Trocar a cópia do FSist pelo XML original: desde 31/12 é pela tela (importar o XML da mesma chave em Notas recebidas); "Bipar nota" no Financeiro.
- Central do Milho: taxas do cartão, vendas lançadas como fiado (1, 2 e 4), taxa de crédito à vista da LOJA MOC,
  produtos de granel. Franquia: testar a regra por apresentação e editar um orçamento real.
- Stone, taxas do mês, regra de dia útil e antecipação automática, pelas telas. O extrato real da Stone destrava a
  entrega 4 do cartão; a planilha do GestãoClick, G1 e G2.
- Retirar a metade antiga do passo do cartão nos primeiros passos (5.56).
- Olho humano no celular, tema escuro, impressão e Manual: a lista por entrega está no histórico.

### Regras que ainda pegam

- **Agente do WhatsApp SEM número desde 21/12**, desconectado pelo usuário. Para voltar: ler o QR do número novo na
  MESMA instância "Atendimento" da Evolution; o Tibé e o n8n não mudam.
- **Máquina usada:** venda com máquina não tem devolução nem troca, só cancelamento. Ela fica fora do quadro Estoque. A
  rota e a categoria guardam o nome antigo (`maquinas-usadas`); a tela se chama Gestão de Máquinas.
- **Notas:** CFOP de venda comum (5.102 e afins) sugere Uso e consumo; a troca do destino fica lembrada no vínculo. O
  servidor limita a 30 importações por pessoa em 10 minutos. O nome dos nós de sistema dos centros de custo é travado.
- **Blob:** `tibe-anexos` (produção) e `tibe-anexos-test`. No desktop o token de teste está no `.env.local` como
  `TESTE_READ_WRITE_TOKEN`: para testar anexos, suba o `next dev` com `BLOB_READ_WRITE_TOKEN` inline.
- **Suíte inteira em 10 minutos:** quatro cópias do banco local com `test:all -- --so=`, cada grupo com o próprio índice do
  Redis; `m4`, `m19` e `m24` num banco vazio. No mesmo banco, grupos ou roteiros paralelos dão falha falsa. Cópia sem `.env` pede as
  chaves de fachada do `ci.yml`, com `CONFIG_ENCRYPTION_KEY` de 32 bytes em base64 (a do CI não serve) e `ASAAS_WEBHOOK_TOKEN`.
- **Roteiro não depende de sobra de outro cenário** e abre a própria conta pela busca ou pela loja: A pagar para em 200 linhas (5.81).
- **Sobra de cenário no banco local dá vermelho falso:** empresa ativa ("Escolha a empresa"), despesa fixa sem loja (500 na
  projeção) e conta sem loja (tesouraria). Arquive, encerre e cancele, nessa ordem, antes do roteiro.
- **Contas da Da Mata:** financeiro zerado em 19/11 e estoque em 03/12, autorizados. Conta PIX: só a `CAIXA DAMATTA -
  PIX - 1076-6`. Cancelar compra anterior a uma contagem faz a contagem tirar a mais (candidato a dívida).

As pastas `research_notes/` e `reports/` (pesquisa de mercado que embasou a
spec) são ignoradas pelo git de propósito: o repositório é público.

### Empório (Módulo 39): em produção, usado pela Agromax

Spec do módulo: [../specs/module-39-meu-emporio.md](../specs/module-39-meu-emporio.md) (decisões até a Q213). Dívidas
em [dividas.md](dividas.md), de 2.15 a 2.27 e de 5.19 a 5.22. Manual em `/manual`, roteiro `manual-emporio`. Os planos
de 06/11 (Q191 a Q213, `test:m95` a `m97`) estão em produção; detalhe em `historico/2026-11.md`. Pendências do usuário
em [pendencias-do-usuario.md](pendencias-do-usuario.md), seção do Empório.

Não ligue recurso nem escreva dado da Da Mata pelo agente: quem faz é o usuário, pela Plataforma e pelas telas.

### Da Mata é a conta real da Agromax (desde 01/11)

A Agromax usa a conta Da Mata Sementes só para o Empório, com as lojas AGROMAX e AGROMAX MOC. A limpeza da
demonstração de 06/11 está em [historico/2026-12.md](historico/2026-12.md).

⚠️ O cenário de demonstração (`scripts/cenario-demonstracao-emporio.ts`) não pode mais rodar na Da Mata.

Pendente do usuário: email e nome da conta de testes nova (depois, rodar o cenário de demonstração nela e mover o
vínculo do WhatsApp); trocar o email de acesso da Da Mata para o da Agromax; os logins da equipe da Agromax.

### 🔴 Segurança: o repositório é público

Todo commit é leitura pública. Fechar exige a conta `tibegestaoagro` (o
`dilton-pleno` tem `push`, não `admin`).

- O `.env.enc` vazou (commit de 24/08, AES-256-CBC); a reescrita de 02/09 com
  `git filter-repo` não removeu a exposição (o GitHub ainda serve os objetos
  por SHA). Falta, e é do usuário: rotacionar as 22 variáveis (adiado em
  27/10), fechar o repositório e pedir ao Suporte do GitHub a coleta dos
  órfãos. Na rotação, o agente guia variável por variável e nunca lê nem
  imprime o valor. ⚠️ O espelho `D:\tmp\tibe-backup-pre-rewrite.git` contém o
  `.env.enc`: apague quando a rotação terminar.
- Alerta do GitGuardian de 06/11 ("Company Email Password exposed", push de
  22:27 UTC): segredo não confirmado; o candidato provável é o par do seed
  `owner@example.com` / `tibe123`, citado na documentação pública (o email
  não existe em produção). Falta o usuário mandar a parte do email que diz o
  arquivo e o commit; proposta: trocar o email do seed por um domínio de
  exemplo. Não repita a comparação de senha contra os hashes de produção.

### Agente do WhatsApp: Fases 1 a 6 em produção, Fase 7 em canário

[Spec](../superpowers/specs/2026-09-14-agente-whatsapp-55-intencoes-design.md),
[relatórios](agente-whatsapp/), detalhe em [historico/2026-09.md](historico/2026-09.md).
O n8n (`UAAA96aJFiiFsQCL`) manda quatro telefones (o usuário, Lucas, Max e
Laíza) para a rota de turno desde 18/09. Mudar a lista:
`scripts/n8n-workflow.ts` (escrita só com `--confirmar`; quem roda é o
usuário). ⚠️ O JSON do fluxo nunca entra no repositório (chave da Evolution).
Canário: `npx tsx scripts/observar-canario.ts [dias]`. Faltam os passos 9 e 10
do [roteiro](agente-whatsapp/roteiro-do-chip.md) e três correções de 29/09 no
celular. Missões 3 e 4 congeladas no classificador.

### Outras pendências do usuário

- Trocar o nome do cadastro "Owner Da Mata" em Ajustes (saudação sem nome).
- O roteiro do estoque no aparelho, a partir do bloco 0:
  [roteiro-aparelho-estoque.md](roteiro-aparelho-estoque.md).
- A lista geral: [pendencias-do-usuario.md](pendencias-do-usuario.md).

### Ambiente

- Os containers `tibe-pg` e `tibe-redis` caem sozinhos. Se uma suíte travar sem
  mensagem, rode `docker ps` antes de culpar o código.
- `npx prisma migrate deploy` contra o Neon pode ser recusado pelo
  classificador mesmo com autorização. Tente uma vez; se bloquear, dê ao
  usuário o comando e confira com `migrate status` antes do push.
- Desktop: um clone só, em `D:\Projetos\tibe-agrogestao` desde 27/11 (saiu
  do `C:`), sem worktrees; Docker em `D:\Docker` (SSD), RAM de 32 GB. Porta 3000 ocupada por outro
  processo: roteiro com `TIBE_BASE="http://localhost:<porta>"` (nunca `127.0.0.1`).
- Roteiro preso em recarga: cofre `a-aba-oculta-e-a-leitura-cedo-imitam-defeito-no-navegador`.
  Se o log do `next dev` mostra "Compiled in 1ms" a cada GET, o cache corrompeu
  (acontece quando o servidor morre à força): pare, apague `.next/dev` e religue.
- No notebook: `node -v` 24.22.1 ou mais; sem o `.claude/settings.local.json`
  (não vai ao git), a migração em produção volta a ser recusada pelo classificador.

## Últimas rodadas

- 24/12: Entrega 1 dos ajustes (NFS-e, CT-e, gerência) e fechamento com a gerência em produção. 28/12: faxina de branches, comentários enxutos e handoff arquivado.
