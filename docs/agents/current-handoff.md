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

Atualizado em 2026-12-28. Tudo o que foi pedido até 24/12 está em produção. O detalhe de cada entrega (commits, juiz,
suítes, roteiros, olho humano) está em [historico/2026-12.md](historico/2026-12.md), e só se lê quando a tarefa pedir.

### Reunião de 28/12: Entrega A EM PRODUÇÃO (`0c95f603`, 28/12), próximo passo é a Entrega B

Desenho `specs/2026-12-28-emporio-ajustes-28-12-design.md` (Q592 a Q614); dívida 5.76; provas em
[historico/2026-12.md](historico/2026-12.md). Migração `20261228120000` aplicada no Neon. No ar: 1, 2, 3, 4 e 7.
**Falta:** o usuário ou a Laiza criar o Igor como Fiscal na Equipe; B (5, 6, 8) com desenho e plano em Fable; a limpeza
(9) só após o usuário fechar com a Agromax o que fica. Uso de verdade em 04/01; pronto até 30/12.

1. A pagar: cartões somam o filtro da lista. 2. A pagar: Editar a conta avulsa. 3. Função "Fiscal" (dá entrada, não paga).
4. Notas: destino "Prestação de serviço"; Bonificação só com motivo. 5. Produto por loja e tipo de produto.
6. Campos de escolha com busca. 7. Menu: grupo novo "Compras". 8. Orçamentos reais viram histórico de
   venda, sem dinheiro nem estoque. 9. Limpeza da conta (ficam clientes, orçamentos e produtos), como em 19/11 e 03/12.

### Economia de tokens (28/12): NA `main`, `572075c0..77750300`, CI e Vercel verdes

- Regra dos comentários em `.claude/rules/convencoes-codigo.md`, por catraca; `npm run so-comentarios` prova a faxina.

### Entregas recentes, todas em produção

| data | entrega | desenho (`docs/superpowers/specs/`) | dívida |
|---|---|---|---|
| 28/12 | Cartão conferido sai do "Vence hoje" (`f1b777bd`); vendedor na edição da venda (`2ea15a5e`) | | 5.75 |
| 24/12 | Fechamento com a gerência e saldo no dia (Q587 a Q591) | `2026-12-24-emporio-fechamento-com-gerencia-design.md` | 5.74 |
| 24/12 | NFS-e, CT-e com destino, pagar pela gerência (Q571 a Q586) | `2026-12-24-emporio-ajustes-24-12-design.md` | 5.73 |
| 23/12 | Limpeza dos grupos 1, 2 e 3 (Q563 a Q570) | plano `2026-12-23-emporio-limpeza-grupos-1-2-3.md` | 5.72 |
| 23/12 | Corrigir e cancelar o pago à vista (Q554 a Q562) | `2026-12-23-emporio-compra-a-vista-design.md` | 5.70 |
| 23/12 | Ajustes de 23/12: uso e consumo, destinos (Q539 a Q553) | `2026-12-23-emporio-ajustes-23-12-design.md` | 5.71 |
| 23/12 | Gestão de Máquinas, etapa 1 (Q527 a Q538) | `2026-12-22-emporio-maquinas-usadas-design.md` | |
| 21/12 | Centros de custo, notas digitadas, acréscimo e contas por loja (Q511 a Q526) | `2026-12-21-emporio-*` | |

**Não provado em produção (pede login):** importar e lançar a NFS-e real; pagar pela gerência; envio de foto de máquina
e a miniatura (`?size=thumb` deve responder `image/webp`); câmera e HEIC em aparelho; o CT-e real da cliente.

### Esperando a Agromax

Mensagem única enviada pelo usuário à Laiza e ao Max em 28/12, com 18 itens:

- **Max (1 a 5), avaliação de compra de máquina:** peças somam ou viram desconto; preço de venda esperado; mão de obra,
  pintura e frete; lista de peças com valor; o valor muda na hora. O nome é Max, não Marc.
- **Laiza respondeu 6 a 9 em 29/12; o Max (1 a 5) fica para depois.** Segmentos: Sementes, Fazenda, Central do Milho e
  Tratores ("inicialmente"); o relatório por segmento mostra quantidade e valor. Em 29/12 ela fechou as duas que faltavam: o produto pode ter vários
  segmentos, e a troca sem dinheiro na gaveta segue (5.74). As respostas estão no desenho de 29/12.
- **Pedido novo de 29/12:** a equipe administrativa está como Gestor e vê o financeiro; ela quer o financeiro só com
  Gerente geral e Financeiro. O Gestor abre A pagar (paga pela gaveta), Estatísticas, Centros de custo, Caixa e Fiado
  (`src/lib/emporio/paginas.ts`). Depois dos áudios de 29/12 virou a função Administrativo. Desenho `specs/2026-12-29-emporio-ajustes-29-12-design.md` (Q615 a Q637), branch `emporio-busca-e-fiado`, aprovado em 29/12. Três planos: 1 = busca, Fiado (5.76), cheques recolhidos e aviso da troca; 2 = Administrativo; 3 = segmento. **Próximo passo: executar o plano 1** (`plans/2026-12-29-emporio-ajustes-29-12-plano-1.md`, 11 tarefas, 5 ondas, sem migração), em Opus, com subagentes; nada dele foi executado. Planos 2 e 3 ainda não escritos (Fable).
- **Testes (10 a 13):** NFS-e, CT-e, Claudia pagar pela gerência, prévia do fechamento de novembro sem confirmar.
- **Envios (14 a 18):** CNPJ da empresa, XML da Freios Turbo e da Tracbel 458084, IE da loja "MG" (AGROMAX TRATORES), XML
  de NFS-e de prefeitura, número novo do agente.

De antes, ainda sem retorno: a árvore de centros de custo refeita em 21/12; a IE das demais lojas; o percentual dos
vendedores; a nota só no papel pela chave (caminho B, Q507, §13 da spec de 14/12); 2 ou 3 XMLs reais e a lista de insumos.

### Pendências do usuário no Empório

- Comissão visível na ficha da venda para qualquer papel: decidir.
- CNPJs reais na spec do Documento Mestre, pública desde 01/12: decidir.
- Trocar a cópia do FSist pelo XML original (5.64); "Bipar nota" no Financeiro.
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
- **Suíte inteira em 10 minutos:** quatro cópias do banco local (`pg_dump` e `pg_restore`) com `test:all -- --so=`, cada
  grupo com o próprio índice do Redis; `m4`, `m19` e `m24` num banco vazio. No mesmo banco, grupos paralelos dão
  conflito de gravação falso. Roteiro de navegador: um por vez.
- **Sobra de cenário no banco local dá vermelho falso:** empresa ativa ("Escolha a empresa"), despesa fixa sem loja (500 na
  projeção) e conta sem loja (tesouraria). Arquive, encerre e cancele, nessa ordem, antes do roteiro.
- **Contas da Da Mata:** financeiro zerado em 19/11 e estoque em 03/12, autorizados. Conta PIX: só a `CAIXA DAMATTA -
  PIX - 1076-6`. Cancelar compra anterior a uma contagem faz a contagem tirar a mais (candidato a dívida).

As pastas `research_notes/` e `reports/` (pesquisa de mercado que embasou a
spec) são ignoradas pelo git de propósito: o repositório é público.

### Empório (Módulo 39): em produção, usado pela Agromax

Spec do módulo: [../specs/module-39-meu-emporio.md](../specs/module-39-meu-emporio.md)
(decisões até a Q213). Dívidas do módulo em [dividas.md](dividas.md), de 2.15 a
2.27 e de 5.19 a 5.22. Manual em `/manual`, roteiro `manual-emporio`.

Os planos de 06/11 (Q191 a Q213, `test:m95` a `m97`) estão em produção;
detalhe em `historico/2026-11.md`. Pendências do usuário em
[pendencias-do-usuario.md](pendencias-do-usuario.md), seção do Empório.

Não ligue recurso nem escreva dado da Da Mata pelo agente: quem faz é o
usuário, pela Plataforma e pelas telas.

### Da Mata é a conta real da Agromax (desde 01/11)

A Agromax usa a conta Da Mata Sementes só para o Empório, com as lojas AGROMAX e
AGROMAX MOC. Em 06/11, autorizado pelo usuário,
`scripts/limpar-demonstracao-conta.ts` apagou em produção 3.688 registros de
demonstração; ficaram 1.556, conferidos antes e depois na mesma transação.
Ficaram de propósito: o Dono, as categorias financeiras, o "Consumidor final" e
o vínculo do WhatsApp do usuário.

⚠️ O cenário de demonstração (`scripts/cenario-demonstracao-emporio.ts`) não
pode mais rodar na Da Mata.

Pendente do usuário:
- email e nome da conta de testes nova (depois, rodar o cenário de
  demonstração nela e mover o vínculo do WhatsApp);
- trocar o email de acesso da Da Mata para o da Agromax;
- os logins da equipe da Agromax.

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
