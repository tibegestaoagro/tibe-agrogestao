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
904 (arquivado em 07/11). Se passar do teto, arquive antes de acrescentar.
Histórico em `historico/2026-08.md` a `historico/2026-11.md` (o detalhe do
Empório, das fases F0 a F5 até os três planos de 06/11, está no de 11).

## Estado atual

- Atualizado em: 2026-12-02. **Frente em curso: Documento Mestre do Empório**
  (Agromax, 30/11; o `.docx` fica fora do git, em
  `docs/ajustes-financeiro-emporio/`, Q411). Desenho:
  [2026-11-30-emporio-financeiro-mestre-design.md](../superpowers/specs/2026-11-30-emporio-financeiro-mestre-design.md)
  (Q398 a Q411, C1 a C7). Roteiro das sete entregas:
  [2026-11-30-emporio-mestre-roteiro.md](../superpowers/plans/2026-11-30-emporio-mestre-roteiro.md).
  Perguntas da Agromax: dívidas 2.78 a 2.103 (respostas de 01/12 na spec §11).

  **Entregas 1 e 1b (empresa e centros de custo, empresa obrigatória): EM
  PRODUÇÃO desde 01/12** (merges `63f28005` e `4a7a1237`; detalhe em
  `historico/2026-12.md`). A `m121` reprova nos 3 primeiros dias do mês
  (dívida 5.33); 5 contas avulsas antigas em "A classificar".

  **Entregas 2 (2a, 2b-1, 2b-2), 3 (cheques) e 4a (tesouraria): EM
  PRODUÇÃO** (detalhe em `historico/2026-12.md`; dívidas 5.34 a 5.38).

  **Respostas da Agromax (01/12):** spec §11 (A01 a A26), dívidas 2.78 a
  2.103. Contas oficiais: Da Mata e Central do Milho; "Max Dias Agromax" em
  verificação pelo usuário.

  **Entrega 4b (fluxo por dia e recorrentes): EM PRODUÇÃO desde 02/12**
  (migração `20261202180000_emporio_fluxo_e_recorrentes` e merge `0b78a87a`,
  autorizados; Vercel e CI verdes; suítes `m155` a `m157`; dívida 5.39).
  **Entrega 5 (conciliação, OFX fictícios): EM PRODUÇÃO desde 02/12**
  (migração `20261202190000_emporio_conciliacao` e merge `edd680ce`,
  autorizados; dívida 5.40). 2.98: ficam as duas contas (4c dentro de cada uma).
  **Disco C: (02/12):** temporários, npm e Chrome de testes no D:. Falta o
  usuário: exclusão do Defender e apagar as pastas velhas do C:.
  **Termo "carimbo" fora da tela: EM PRODUÇÃO desde 02/12** (merge
  `f13106a8`, autorizado; Vercel e CI verdes). Junto foram a limpeza da conta
  do seed numa passada e o `TIBE_CHROME_PERFIL`.
  **OFX real do Bradesco: EM PRODUÇÃO desde 02/12** (merge `afb50fc2`,
  autorizado; Vercel e CI verdes): `DTASOF 00000000` vale como sem data;
  `.gitattributes` com os OFX de exemplo `-text`. Respostas da Agromax de
  02/12 nas dívidas 2.98, 2.99, 2.101 e 2.103 e na spec §11. O usuário
  mandou à Laiza em 02/12 a mensagem de confirmação (loja "AGROMAX", contas
  por CNPJ, planilha); planilha: esperar a aprovação (decisão do usuário).
  **Entrega 4c-1 (transferência entre empresas, devolução, posição; Q414 a
  Q416): PRONTA na branch `ambiente-e-proximas`, SEM merge e SEM migração no
  Neon** (commits `5a0bbfb6` a `74a7e913`; suítes `m161` a `m163`; roteiro
  `emporio-entre-empresas` 82 ok; `test:all` 165/166, só a `m121` do início
  do mês; juiz Sonnet 6/10, achado corrigido; dívida 5.41). Migração em duas:
  `20261203115900` (enum, aditiva) e `20261203120000`; a principal só se
  ensaia com ROLLBACK depois da do enum confirmada. Falta, com autorização:
  aplicar a do enum no Neon, ensaiar a principal, aplicá-la, merge e push.
  **Próximo:** essa autorização; depois 4c-2 (encontro de contas), 4c-3
  (juros e multa desligados), Entrega 6 e Entrega 7 (ordem do usuário). A
  Agromax ainda confirma loja "AGROMAX", contas por CNPJ e planilha.
- A frente de UX do Empório terminou: ondas 1 a 7 e os ajustes de 28/11 em
  produção, nada sem merge (detalhe em `historico/2026-11.md`).
- Em produção até 24/11 (detalhe em `historico/2026-11.md`): lint zerado;
  decisões pendentes D1 a D7 (Q374 a Q386, `m129`); data da baixa (Q370 a
  Q373, `m127`); sobras sem a Agromax (`m128`); plano do GestãoClick A, B, C,
  D, H e paginação. Falta a Central do Milho editar as vendas 1, 2 e 4 e a
  taxa de crédito à vista da LOJA MOC; Laiza e Cláudia validam a data da baixa
  contra o extrato; G1 e G2 esperam a planilha do GestãoClick e o XML de nota.
  Da Mata: financeiro zerado em 19/11 (autorizado); próxima venda nº 1.

### Abertas das entregas de 09 a 13/11 (todas em produção)

Contas PIX: na Da Mata só a `CAIXA DAMATTA - PIX - 1076-6`. Franqueado: ⚠️
cancelar compra anterior a uma contagem faz a contagem tirar a mais (candidato
a dívida). Cartão: abertas 2.60, 2.62, 2.63; a entrega 4 depende do extrato
real da Stone.

### ⏭️ Próximo passo

0. Central do Milho (orientação entregue ao usuário em 16/11):
   cadastrar taxas do cartão e editar as vendas lançadas como fiado; converter
   os produtos de granel. Transcrição em `docs/financeiro-reuniao/` (fora do git).
   Contas PIX: a Agromax cadastra as contas PIX das lojas e do site (CNPJ,
   favorecido, onde vale) e define a padrão de cada loja.
   Franqueado: em produção desde 23/11, a Agromax testa (Caixa
   escolhe, devolução com crédito). A Agromax testa o custo único (contar,
   depois lançar a compra).
1. Na Agromax: criar a regra por apresentação (FRANQUIA) e editar e cancelar um orçamento real; conferir o boleto e o "Em nome de" numa venda real.
2. Na Agromax (usuário, pelas telas): Stone, taxas do mês, regra de dia útil
   e, se usar, a antecipação automática; confirmar as decisões do agente do
   cartão e do frete; responder o setor; decidir se o vendedor vê o líquido
   efetivo (2.63). Depois: Q239 a Q243; cenário de demonstração.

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
- `test:all` repetido no dia reprova a `m19` (lock do Redis): `FLUSHALL` local.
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

- 02/12: termo "carimbo" fora da tela em produção (merge autorizado); OFX real do Bradesco lido (correção sem merge); respostas da Agromax registradas.
- 01/12 (3): fatia 2b-1 do Documento Mestre (desconto, encargos, vários meios, lote; Q412) em produção (migração e merge autorizados na conversa).
- 01/12 (2): Entrega 2a do Documento Mestre (baixa parcial, estorno, saldo negativo) em produção (migração e merge autorizados na conversa); plano da 2b.
- 01/12: Entrega 1 do Documento Mestre (empresa e centros de custo) em produção (migração e merge autorizados na conversa); auditoria e plano da Entrega 2a.
- 30/11: limpeza de `docs/` (segue no git; vídeos apagados); Documento Mestre do Empório: diagnóstico, desenho aprovado, roteiro e plano da Entrega 1, dívidas 2.78 a 2.97. Branch `ux-emporio`, sem merge, sem código.