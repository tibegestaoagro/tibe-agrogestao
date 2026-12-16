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

- Atualizado em: 2026-12-16 (**Frente em curso: importar vários XMLs de uma vez em Notas recebidas** (Q508: no lugar do caminho B, pelas respostas do setor de notas da Agromax em 10 áudios de 16/12, fora do git em `docs/audios-laiza-16122026/`; Q509: um botão "Aceitar as N não oficiais" com confirmação que lista os arquivos). Spec [2026-12-16-emporio-notas-em-lote-design.md](../superpowers/specs/2026-12-16-emporio-notas-em-lote-design.md) (`331e89e1`), plano [2026-12-16-emporio-notas-em-lote.md](../superpowers/plans/2026-12-16-emporio-notas-em-lote.md) (`55f2d899`, 3 tarefas: lógica pura e `m238`, painel e Manual, cenário e roteiro `emporio-notas-lote`). Branch `emporio-notas-em-lote` a partir da `main` `f6e26da4`, SEM migração, só tela. Execução subagent-driven, ledger em `.superpowers/sdd/2026-12-16-emporio-notas-em-lote/progress.md`. Próximo passo: executar a Task 1. Depois da produção: mensagem de WhatsApp ao setor com o passo a passo da importação. Antes: **correção do Vender EM PRODUÇÃO após o merge de 16/12**, branch `emporio-formas-sem-loja`, sem migração: a Laiza achou que as formas de cartão não apareciam; dados e servidor certos em produção, a tela abre sem loja quando a pessoa tem mais de uma e não buscava as formas, sem aviso. Agora avisa "Escolha a loja para ver as formas de cartão" e mostra a falha da busca. Roteiro `emporio-cartoes` com o passo 1b, provado nos dois sentidos, 38 ok; `emporio-balcao-rapido` 162 ok. No banco local, as empresas "Tes Alfa" e "Tes Beta" foram arquivadas: com duas empresas ativas os cenários morrem em "Escolha a empresa". Caminho B segue à espera da Laiza. Antes: 15/12, Ondas A, C, B1, B2 e B3 em produção; juiz final Opus 7/10; onda de correção do juiz em produção desde 15/12 (`06d8f360`, CI e Vercel verdes); **Onda D (crédito do franqueado de volta e IE da loja) EM PRODUÇÃO desde 15/12** (merge `4d132a68`, migração no Neon antes do push, CI e Vercel verdes); ver "Frente nova (14/12)"). Antes: **Frente em curso: Documento Mestre do Empório**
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
  **EM PRODUÇÃO desde 02/12:** Entrega 4b (fluxo e recorrentes, merge
  `0b78a87a`, dívida 5.39), Entrega 5 (conciliação, `edd680ce`, 5.40),
  "carimbo" fora da tela (`f13106a8`), OFX real do Bradesco (`afb50fc2`) e
  Entrega 4c-1 (entre empresas, `00eac563`, 5.41). 2.98: ficam as duas contas.
  Respostas de 02/12: dívidas 2.98 a 2.103. Disco C: falta o usuário.
  **EM PRODUÇÃO:** Entrega 4c-1b (A receber por título e planilha de centros,
  Q421 a Q424; merge `0529b5fc`, juiz 8/10, dívida 5.42) e Entrega 4c-2
  (encontro de contas, Q416 a Q420; merge `102daaa6` em 03/12, migração no
  Neon com ensaio limpo, CI e Vercel verdes, juiz 7/10, dívida 5.43; olho
  humano: tabela do encontro no celular e texto do manual).
  **Ambiente (03/12):** `npm run dev:parar` encerra o next dev e apaga `.next/dev`.
  **Entrega 4c-3 (juros e multa, desligados; Q425 a Q428): EM PRODUÇÃO
  desde 03/12** (merge `f41b23dc`, juiz 8,5/10, dívida 5.44).
  **Entrega 6a (fechamento financeiro, guarda do período, quatro permissões;
  Q429 a Q431): EM PRODUÇÃO desde 03/12** (C104 a C113; merge `6a94612b`,
  migração no Neon). Juiz 8/10; dívida 5.45. Olho humano: Fechamentos, Equipe.
  **Entrega 6b (fechamento econômico; C114 a C120, Q432): EM PRODUÇÃO desde
  03/12** (merge `9528f5ac`, sem migração). Juiz 8/10, dívida 5.46; `test:all`
  182/183 (só a `m121`). Olho humano: "Fechar o resultado" no celular.
  **Entrega 7a (DRE e configurações neutras; C121 a C127, Q433 a Q435): EM
  PRODUÇÃO desde 03/12** (merge `192e57ae`, migração no Neon com ensaio limpo,
  CI e Vercel verdes). Juiz 8/10, dívida 5.47; olho humano: impressão, tema escuro.
  **Entrega 7b (itens, ABC, comparações; C128 a C134, Q436 a Q438): EM
  PRODUÇÃO desde 03/12** (merge `3c918bcb`, sem migração); juiz 8/10, dívida
  5.48. **Entrega 7c (equilíbrio, estoque, sem vendas; C135 a C140, Q439 a Q441): EM PRODUÇÃO desde 04/12**
  (merge `d773cd9a`, sem migração); juiz 8/10, dívida 5.49; olho humano: abas no celular. **7d (A03, custo médio por empresa; C141 a C145, Q442 a Q444): EM PRODUÇÃO desde 04/12** (merge `213bf31d`; migração no Neon com ensaio em ROLLBACK limpo, CI e Vercel verdes, rota em `/docs/api`). Juiz 9/10, `test:all` 194/194, dívida 5.50. A chave nasce "loja": nada muda até o Dono ligar pela tela. Olho humano: seção Custo médio no celular e no tema escuro. **Juiz final Opus 5.5 (04/12): 6/10** (detalhe em `historico/2026-12.md`). **Entrega 7e (correções do juiz final; C146 a C150, Q445, Q446): EM PRODUÇÃO desde 04/12** (merge `6cac15dd`, sem migração; CI e Vercel verdes, `/docs/api` com as 22 linhas). Juiz sonnet 8/10, onda única revisada limpa, `test:all` 196/196, dívida 5.51. A frente do Documento Mestre está fechada. **EM PRODUÇÃO desde 05/12 (merge `acc3db37`, CI e Vercel Production verdes): Vender volta a uma coluna, com tudo à vista** (pedido da Agromax; decisões do usuário: ordem de 25/11 com o Vendedor logo depois do Cliente, teclas ao lado do campo, "Mais opções" deixa de existir; referência `df12933e^`). 11 roteiros do balcão verdes, fotos e GIFs do balcão refeitos, `m132` e `m136` verdes. Olho humano: a tela no celular e a reação da Agromax. Na conta do seed local, "Conc Empresa" foi arquivada (com duas empresas ativas os cenários antigos morrem em "Escolha a empresa"). Olho humano: linha "(+) Receitas sem classificação" na DRE e as recusas `PERIODO_FECHADO` novas. **Frente nova (07/12): ajustes do financeiro da Agromax**, levantados na reunião gravada (vídeo fora do git, `.gitignore` em `4297faa3`). Spec com o estado atual de cada item, as decisões Q447 a Q450 e as seis ondas: [2026-12-07-emporio-ajustes-do-financeiro-design.md](../superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md). Q451: forma de pagamento por cima da maquininha. **Onda 1 EM PRODUÇÃO desde 07/12** (merge `3913002e`, Vercel Production verde, sem migração; olho humano: transferência na vista Por cliente, planilha e folha com o nome, celular): plano [2026-12-07-emporio-ajustes-financeiro-onda-1.md](../superpowers/plans/2026-12-07-emporio-ajustes-financeiro-onda-1.md) (C151 a C158, sem migração), branch `ajustes-financeiro-onda-1` enviada (`b43e52a8..8e67fcdf` mais o commit do handoff). 8 tarefas revisadas (3 com uma rodada de correção), roteiro novo `emporio-ajustes-financeiro` com 69 confere e prova nos dois sentidos, juiz Sonnet 8/10 sem achado concreto, `test:all` 199/201 (`m155` e `m164` falham igual antes da onda), dívida 5.52. **Onda 2 EM PRODUÇÃO desde 08/12** (merge `416e8376`, migração no Neon com ensaio em ROLLBACK limpo, Vercel verde; A7, consulta de pagas e recebidas por quem recebeu; Q452 a Q455, C159 a C166): plano [2026-12-07-emporio-ajustes-financeiro-onda-2.md](../superpowers/plans/2026-12-07-emporio-ajustes-financeiro-onda-2.md), branch `ajustes-financeiro-onda-2` (`4fee55d2..ca786d5b` mais o handoff). 8 tarefas revisadas (2 com uma rodada de correção), roteiro novo `emporio-consulta-pagos`, juiz Sonnet 8/10, onda única de correção do juiz, `test:all` 204/205 (só `m155`), dívida 5.53. Migração `20261207120000_despesa_fixa_destinatario` (coluna nula, índice, FK) aplicada no Neon antes do push. Olho humano: rótulo do encontro de contas no Pago, celular. **Onda 3 EM PRODUÇÃO após o merge de 08/12** (B1 arquivar conta e B2 saldo com agendados; Q447, Q448, Q456 a Q459, C167 a C175): plano [2026-12-08-emporio-ajustes-financeiro-onda-3.md](../superpowers/plans/2026-12-08-emporio-ajustes-financeiro-onda-3.md), branch `ajustes-financeiro-onda-3` (`203c8dbb..2ca47c74` mais o handoff). 6 tarefas revisadas (1 com uma rodada de correção), roteiro novo `emporio-arquivar-e-agendados` provado nos dois sentidos, juiz Sonnet 7/10 (o achado principal contestado com prova na `m203`), onda única de correção, `test:all` 207/208 (só `m155`; `m141` e `m153` colidiram com o roteiro e passam sozinhas), dívida 5.54. Migração `20261208120000_conta_arquivada` (coluna, índice e o UPDATE que marca como arquivada a conta do Empório cancelada pela tela) vai ao Neon com ensaio em ROLLBACK ANTES do push; o ensaio deve marcar só a conta avulsa da Da Mata. Olho humano: Arquivadas e "Com agendados" no celular e no tema escuro, páginas do Manual. **Onda 4 EM PRODUÇÃO após o merge de 08/12** (B4: sangria para a gerência ou para uma conta bancária da empresa, o Financeiro confirma sangria e malote, passagem de gaveta para gaveta na mesma empresa; Q450, Q460 a Q463, C176 a C184): plano [2026-12-08-emporio-ajustes-financeiro-onda-4.md](../superpowers/plans/2026-12-08-emporio-ajustes-financeiro-onda-4.md), branch `ajustes-financeiro-onda-4` (`6e554c8b..82872f64` mais o handoff). 5 tarefas revisadas (1 com uma rodada de correção), roteiro novo `emporio-sangria-e-gaveta` provado nos dois sentidos, juiz Sonnet 9/10 sem achado importante, onda única de correção, `test:all` 210/211 (só `m155`), dívida 5.55. Migração `20261208150000_sangria_destino_e_gaveta` (3 colunas nulas, índice, 3 FKs) vai ao Neon com ensaio em ROLLBACK ANTES do push. Olho humano: painéis da sangria e da passagem no celular, relatório do turno impresso. **Onda 5 dividida (Q464 a Q470):** 5a = cadastro das formas de pagamento, Vender com a lista de formas, taxas de hoje virando formas; 5b = taxa da antecipação ao marcar o cartão como recebido (despesa paga, Q469). **Onda 5a EM PRODUÇÃO desde 08/12** (merge `8bded9ac`, CI e Vercel verdes, `payment-methods` em `/docs/api`; migração no Neon com ensaio em ROLLBACK limpo; conversão gravada, autorizada, só na Da Mata e na Central do Milho, com o parcelado desligado na Da Mata: Da Mata "Maquininha débito" e "Maquininha crédito", Central "STONE débito" e "STONE crédito", ligadas, mais as iniciais desligadas; Max Dias Agromax ficou de fora por decisão do usuário. Falta: retirar a metade antiga do passo do cartão nos primeiros passos, dívida 5.56): plano [2026-12-08-emporio-ajustes-financeiro-onda-5a.md](../superpowers/plans/2026-12-08-emporio-ajustes-financeiro-onda-5a.md) (C185 a C194), branch `ajustes-financeiro-onda-5` (`604980ff..9d8786ec` mais o handoff). 7 tarefas revisadas (3 com uma rodada de correção), roteiro novo `emporio-formas-de-pagamento` (a prova viva achou o rótulo cru do tipo, consertado), juiz Sonnet 8/10 (maquininha arquivada com forma ligada; reativar a da forma), onda única de correção, `test:all` 213/215 (`m155` conhecida; `m207` era defeito da própria suíte da Onda 4, corrigido e verde), dívida 5.56. Ordem usada no merge: migração, ensaio da conversão (só lê), conversão com `--gravar` ANTES do push (o código antigo não lê as tabelas novas), merge e push. Olho humano: painel da forma e Vender no celular e no tema escuro, Manual. **Onda 5b EM PRODUÇÃO desde 08/12** (merge `7c919995`, autorizado; CI e Vercel verdes, sem migração; recebido no cartão com a taxa da antecipação, pela venda; Q469, Q471 a Q473, C195 a C199; SEM migração): plano [2026-12-08-emporio-ajustes-financeiro-onda-5b.md](../superpowers/plans/2026-12-08-emporio-ajustes-financeiro-onda-5b.md), branch `ajustes-financeiro-onda-5b` (`bdf2f5e3..b639a4ba` mais o handoff). 3 tarefas revisadas; a tela teve duas rodadas de correção (painel usava a lista filtrada; a prova viva achou a parcela já caída e não conferida fora do botão e do total, consertado e coberto pelo roteiro). Roteiro novo `emporio-recebido-com-taxa` provado nos dois sentidos; `emporio-antecipacao`, `emporio-cartoes` e `emporio-f3b` verdes. Juiz Sonnet 9/10 sem achado importante, onda única de correção revisada limpa (conflito esgotado com a venda aberta ganhou recusa própria), `test:all` 216/217 (só `m155`), dívida 5.57. Atalho sobre `anteciparAction`, cujo núcleo aceita a parcela já caída só por este caminho. Rota nova `sales/[id]/card-receipt` (confirmar em `/docs/api` depois do deploy). Olho humano: painel no celular e no tema escuro, Manual. **Onda 6 EM PRODUÇÃO desde 09/12** (merge `89d97330`, autorizado; CI e Vercel verdes, sem migração; B5, o Caixa em abas Gavetas, Contas, A receber, Transferências e Movimentos; Q474 a Q477, C200 a C206; SEM migração):** plano [2026-12-08-emporio-ajustes-financeiro-onda-6.md](../superpowers/plans/2026-12-08-emporio-ajustes-financeiro-onda-6.md), branch `ajustes-financeiro-onda-6` (`3bccca40..26aee892` mais o handoff). 6 tarefas revisadas (4 com rodada de correção), roteiro novo `emporio-caixa-abas` provado nos dois sentidos, 30 roteiros antigos que abrem o Caixa passados (os que seguem vermelhos são de causa fora da onda, na dívida 5.58), Manual e 7 figuras refeitos, juiz Sonnet 8,5/10 sem achado importante, onda única de correção revisada limpa, `test:all` 218/219 (só `m155`). O "aviso de saldo negativo" que sumia no roteiro do estorno NÃO é defeito: era a alçada de R$ 500 deixada por outros cenários no seed. Olho humano: as abas no celular e no tema escuro, Manual do Caixa. **Juiz final Opus 5.5 da frente (09/12, `c4154836^..89d97330`): 7/10**, dois achados importantes conferidos no código e seis menores, todos na dívida 5.59; `check`, `tsc`, `lint`, m194 a m216, `test:isolation`, `test:docs-api` e `test:drift` verdes na rodada dele.
  **Da Mata, estoque zerado em 03/12 (autorizado):** 470 movimentações, 67
  produções e 124 linhas do Histórico, por `scripts/zerar-estoque-conta.ts`.
  Ficaram cadastro, limites, as 2 vendas e o financeiro (a venda nº 1 é o
  teste de fiado e conciliação da equipe).
- Em produção até 24/11 (e a frente de UX do Empório, ondas 1 a 7) (detalhe em `historico/2026-11.md`): lint zerado;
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

**Frente dos ajustes do financeiro: FECHADA, em produção** (Onda 7, merge `895a1fa8` em 09/12; Q478, Q479; resto na dívida 5.59). Pendências herdadas: dívida 5.56 e o olho humano das Ondas 1 a 7 (celular, tema escuro, Manual).

**Frente nova (14/12): saldo projetado, insumo e entrada de nota pelo XML.** Spec [2026-12-14-emporio-notas-e-saldo-projetado-design.md](../superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md) (Q480 a Q489; comissão, e-mail e certificado ficam fora). Ondas: A (saldo projetado, insumo e embalagem só para compra), B1 (ler o XML com as travas de segurança, lista, descarte), B2 (lançar), B3 (bipar, Manual). Branch `emporio-notas-e-saldo-projetado`. **Onda A EM PRODUÇÃO após o merge de 14/12** (fast-forward da branch na `main`; migração aplicada no Neon antes do push, com ensaio em ROLLBACK limpo: 179 produtos e 343 apresentações intactos, colunas novas todas falsas) (plano [2026-12-14-emporio-onda-a-saldo-projetado-e-insumo.md](../superpowers/plans/2026-12-14-emporio-onda-a-saldo-projetado-e-insumo.md), `16cd0137..11bae051`): 6 tarefas revisadas limpas, roteiro novo `emporio-onda-a` (40 confere, provado nos dois sentidos), juiz Sonnet 8/10, onda única de correção revisada limpa, `test:all` 224/227 (`m155` antiga; `m70` com data fixa vencida; `m223` travava e foi corrigida), dívida 5.60. Olho humano: faixa "Daqui para frente" e selo "Agendado" no celular e no tema escuro, interruptores de insumo no celular, Manual. **Onda B1 EM PRODUÇÃO após o merge de 14/12** (autorizado na conversa; fast-forward da branch `emporio-notas-onda-b1` na `main`; as três migrações aplicadas no Neon ANTES do push, com ensaio em ROLLBACK limpo: tabelas novas vazias, chaves da empresa e do fornecedor em NO ACTION, colunas da assinatura certas, índices parciais intactos, fornecedores, empresas e usuários iguais antes e depois). Juiz 9/10, dívida 5.61. Rebaseada sobre a `main` `5988242a` em 14/12 (noite). **Revisão Q499 e Q500 PRONTA** (plano [2026-12-14-emporio-onda-b1-fsist-e-cpf.md](../superpowers/plans/2026-12-14-emporio-onda-b1-fsist-e-cpf.md), `58bea08e..` o commit deste handoff): 4 tarefas revisadas (servidor e tela com uma rodada de correção cada), suíte nova `m231`, roteiro `emporio-notas-b1` com 97 confere e provado nos dois sentidos, os dois XML reais conferidos só lendo (o primeiro passa; o do FSist cai em `NFE_ASSINATURA_NAO_OFICIAL` com o aceite, titular "www.fsist.com.br (SEM VALIDADE JURÍDICA)"), juiz Sonnet 8/10 (regra da Sefaz frouxa, corrigida), onda única revisada limpa, `test:all` 232/234 (só `m70` e `m155`, antigas), dívida 5.64. Migrações aplicadas: `20261214180000_notas_recebidas`, `20261214190000_notas_recebidas_fk_no_action`, `20261214200000_nota_assinatura_nao_oficial`. **Onda B2 (lançar a nota) EM PRODUÇÃO após o merge de 14/12** (autorizado na conversa; fast-forward da branch `emporio-notas-onda-b2` na `main`; as duas migrações aplicadas no Neon ANTES do push, com ensaio em ROLLBACK limpo: tabelas novas vazias, chaves de negócio em NO ACTION, índices parciais intactos, 4 compras e 179 produtos iguais antes e depois, nenhuma nota importada ainda em produção) (a partir da `main` `f6f43943`; plano [2026-12-14-emporio-onda-b2-lancar-notas.md](../superpowers/plans/2026-12-14-emporio-onda-b2-lancar-notas.md), `5fe4adaa..` o commit deste handoff). Q501 (decisão do usuário): quem lança nota (Dono, Gerente geral, Financeiro) cria o produto e a embalagem de dentro da nota; fora da nota, a chave continua. 8 tarefas revisadas (3 com uma rodada de correção); suítes novas m232, m233 e m234 (vistas falhando por mutação); roteiro novo `emporio-notas-b2` com 107 confere (provado nos dois sentidos na Task 6; o confere do link "Abrir o caixa" da onda final não foi); `emporio-notas-b1` ajustado ao botão Lançar (98 confere). Juiz Sonnet 8/10 sem Critical nem Important; onda única de correção revisada limpa (4 de 4). `test:all` 233/237: `m70` e `m155` antigas; `m164` e `m207` falham entre 21h e 24h de Brasília por defeito das próprias suítes (dívida 5.65). Dívida 5.65. Migrações aplicadas: `20261215120000_nota_lancamento` (enum, 4 colunas na nota, 4 no item, 2 tabelas novas) e `20261215130000_nota_item_em_total` (coluna `in_total`, padrão verdadeiro). **Onda B3 (bipar e Manual) EM PRODUÇÃO após o merge de 15/12** (autorizado na conversa; fast-forward da branch `emporio-notas-onda-b3` na `main`, a partir da `main` `b7a72c11`, SEM migração), plano aprovado pelo usuário com as chamadas C1 a C6: [2026-12-15-emporio-onda-b3-bipar-e-manual.md](../superpowers/plans/2026-12-15-emporio-onda-b3-bipar-e-manual.md), `c04d096f..` o commit deste handoff. Bipar ou digitar a chave do DANFE abre a nota (Notas recebidas, permissão `notas`) e acha a compra para receber (Compras, `vendedor_da_loja`); rotas GET `received-invoices/by-key/:chave` e `purchases/by-invoice-key/:chave`. 5 tarefas revisadas (3 com uma rodada de correção: data do recebimento e busca atrasada na tela, Enter do leitor no roteiro); suítes novas m235 (69 checks, ordem das checagens provada) e m236; roteiro novo `emporio-notas-b3` (64 confere, Enter de verdade pelo cdp, provado nos dois sentidos); B1 98 e B2 107 verdes; parte nova do Manual "Notas recebidas (XML)" com três figuras. Juiz Sonnet 9/10 sem Critical nem Important; onda única de correção revisada limpa. `test:all` 237/239 (só `m70` e `m155`, antigas). Dívida 5.66. CI e Vercel verdes no `4ec7a577`. **Juiz final Opus 5.5 da frente de 14/12 (15/12, `16cd0137^..4ec7a577`): 7/10** (R1 8, R2 10, R3 8, R4 7, R5 9; check, tsc, lint, m222 a m236, isolation, docs-api e 16 suítes antigas verdes na rodada dele). Achados conferidos no código pela sessão: (1, ALTO, B2) `destinoPeloCfop` (`src/lib/emporio/nfe/destino.ts`) só aceita CFOP 1.xxx e 2.xxx, mas o XML do fornecedor traz o CFOP de SAÍDA dele (5.xxx e 6.xxx; os dois XML reais têm 5403 e 5101): com nota real a sugestão por CFOP nunca dispara, a dica "Achado pelo código de barras" nunca aparece (só aparece quando o destino sugerido bate) e o Manual promete as duas; a spec §5.4 pediu "x = 1 ou 2", então é decisão do usuário. (2, MÉDIO, B1 com B2) nota de fornecedor arquivado importa, mas lançar recusa com `supplier_id` (mercadoria) ou 404 "Fornecedor não encontrado." em `emporio_supplier_id` (só despesa), nenhum dos dois no `ORDEM` do painel: cai no rodapé sem dizer o que fazer. (3, BAIXO, B1) recusa da cadeia ICP-Brasil sem Histórico (§6.4.5; dívida 5.64). (4, BAIXO, B1) Histórico guarda só 12 caracteres do SHA-256 (§6.1). (5, BAIXO, B2) `paid_at` recusado na despesa à vista cai no rodapé, não em Data da compra. Branch de trabalho `emporio-frente-14-12-juiz-final` (a partir da `main` `4ec7a577`). **Onda de correção do juiz final EM PRODUÇÃO após o merge de 15/12** (autorizado na conversa; fast-forward da branch `emporio-frente-14-12-juiz-final` na `main`, SEM migração): o usuário decidiu Q502 (ler o CFOP de saída: 5/6.101, 102, 401, 403, 405 mercadoria; 910 bonificação; 653, 656, 667 despesa; o resto nada) e Q503 (os cinco achados numa onda só), registradas na spec (`8eceebf0`). Plano aprovado ("pode seguir"), com as chamadas C1 a C6: [2026-12-15-emporio-correcoes-do-juiz-final.md](../superpowers/plans/2026-12-15-emporio-correcoes-do-juiz-final.md) (`d4a7edc5`), SEM migração. Commits `35f1c664` (CFOP de saída), `3f06065a` (servidor: `FORNECEDOR_ARQUIVADO` 422 sem campo, cadeia no Histórico com titular e autoridade, SHA-256 inteiro, `paid_at` em `purchased_at`, despesa avulsa 422 em `emporio_supplier_id`), `37475a06` (aviso na nota, linha do código de barras, roteiro B2) e `c1264854` (`/docs/api`, Manual, roteiro, da revisão final). 3 tarefas revisadas limpas (a Task 2 com prova por mutação das 6 peças); revisão final Sonnet com uma onda única de correção, re-revisada limpa; juiz Sonnet 8/10 (a `m233` caiu 2 de 8 vezes com o `test:all` ao lado: causa provada, as suítes de NF-e dividem o arquivo do pacote de teste; sozinha 3 de 3 verdes). `test:all` 237/239 (só `m70` e `m155`, antigas); roteiro `emporio-notas-b2` 121 confere, provado nos dois sentidos; B1 98 e B3 64 verdes; figuras do Manual iguais (o cenário do Manual usa CFOP de entrada). Dívida 5.67. CI e Vercel verdes no `06d8f360`. **Onda D PRONTA NA BRANCH (15/12, à noite):** as 6 tarefas revisadas, revisão final com onda única de correção re-revisada, juiz Sonnet 8/10 (achados de texto corrigidos em `79291f2f`), `test:all` 238/240 (só `m70` e `m155`, antigas), roteiros `emporio-franqueado` (285 confere), `emporio-comissao`, `emporio-orcamento`, `emporio-balcao-rapido` e `emporio-vendedor` verdes, dívida 5.68. Ensaio da migração no Neon em ROLLBACK limpo: só a venda 5 fica `false` (a 4 é anterior à Onda C e foi paga com o crédito; a medição antiga estava 3 h deslocada pelo driver `pg`, correção na Q505 da spec), IE nula nas 11 lojas, impressões digitais iguais. **EM PRODUÇÃO desde 15/12** (autorizado na conversa: migração `20261215150000_onda_d_credito_e_ie` aplicada no Neon com a URL Direct depois de um segundo ensaio limpo; conferido só lendo: 1 venda `false` (a 5), 55 `true`, 0 lojas com IE; fast-forward `06d8f360..4d132a68`; CI e Vercel verdes). Este registro foi para a branch `emporio-onda-d-franqueado` e chega à `main` no próximo merge autorizado. Olho humano: o campo "Inscrição estadual" no cadastro da loja, o total do balcão com crédito, o impresso com o crédito repartido. A Agromax precisa preencher a IE das lojas. **Próximo: a frente do caminho B (lançar a nota impressa pela chave, Q507).** Desenho iniciado em 15/12 e PARADO à espera da Laiza: o usuário mandou a ela 6 perguntas (quem pega o papel primeiro, loja ou escritório; o que fazem hoje; quantas por semana e de quais fornecedores; o que dá errado; se o XML chega depois por e-mail; se precisam dos itens um a um ou só fornecedor, total e parcelas). As respostas decidem a tela (Notas recebidas ou o receber da loja), o tamanho (nota digitada completa, que exige tornar opcionais XML, protocolo e SHA-256 em `EmporioReceivedInvoice`, ou só a chave presa ao Lançar compra) e se a nota digitada pode receber o XML depois. Contexto completo (o que existe hoje, os caminhos A, B e C, as 6 perguntas e o que cada resposta decide) na §13 da spec de 14/12. Ao retomar: colar as respostas, ou transcrever o áudio, e seguir o brainstorming com as abordagens; a frente ganha spec própria e branch nova a partir da `main`. Contexto: três áudios da Laiza (fora do git, `docs/financeiro-emporio-15122026/`, agora no `.gitignore`) desfazem a Q490: o crédito do franqueado volta a ser cobrado do cliente, rateado nos itens do impresso e fora do Resultado (Q504); as vendas 4 e 5 da regra da Q490 ficam como foram (Q505, conferido só lendo: são as únicas com crédito em produção; 58 orçamentos abertos com crédito voltam sozinhos); inscrição estadual da loja no cabeçalho do impresso (Q506); a nota impressa pela chave (caminho B) vem depois (Q507). Spec §12 (`d85c662d`), plano aprovado ("pode seguir") com C1 a C7: [2026-12-15-emporio-onda-d-credito-do-franqueado.md](../superpowers/plans/2026-12-15-emporio-onda-d-credito-do-franqueado.md) (`5f092f15`), branch `emporio-onda-d-franqueado`, COM migração (coluna `EmporioSale.franchisee_credit_charged`, `Establishment.state_registration`). A frente de 14/12 das notas está fechada. Pendências do usuário: comissão visível na ficha da venda para qualquer papel; trocar cópia do FSist pelo XML original (5.64); avisar a Agromax dos vendedores sem percentual. Olho humano: o aviso do fornecedor arquivado e a linha "Achado pelo código de barras" no celular e no tema escuro. Lições da B2 e da B3 no cofre: `o-roteiro-que-clica-no-botao-nao-prova-o-enter-do-leitor`, `a-conferencia-19-le-a-acao-pelo-prefixo-do-nome` e o acréscimo de 15/12 em `agentes-da-mesma-onda-veem-o-plantio-um-do-outro`. Olho humano: Bipar nota no celular, a borda do bloco do resultado, o leitor físico. Olho humano: o painel de lançar a nota no celular, o link "Abrir o caixa" dentro do campo. Olho humano: Notas recebidas no celular e no tema escuro, o aceite do FSist com um XML real. **Onda C (encaixe de 14/12, à tarde; spec §11, Q490 a Q495): vendedor com comissão, crédito do franqueado fora do total, inscrição estadual no impresso.** Spec aprovada pelo usuário; branch `emporio-onda-c-comissao` a partir da `main` (independente da B1). **EM PRODUÇÃO após o merge de 14/12** (autorizado na conversa; fast-forward da branch na `main`; migração aplicada no Neon ANTES do push, com ensaio em ROLLBACK limpo: 13 vendedores em 5 contas, 54 vendas e 583 orçamentos ligados, 0 sem vendedor, 0 com vendedor de outra conta, impressões digitais de vendas, orçamentos e caixa iguais antes e depois; conferido de novo depois de aplicar): plano [2026-12-14-emporio-onda-c-vendedor-e-comissao.md](../superpowers/plans/2026-12-14-emporio-onda-c-vendedor-e-comissao.md), `00cbb16d..` o commit deste handoff. 6 tarefas revisadas limpas; roteiro novo `emporio-comissao` (108 confere, provado nos dois sentidos); 7 roteiros antigos do balcão reescritos para a regra nova, todos verdes, nenhum defeito real; juiz Sonnet 8/10 (textos que diziam que o crédito não é despesa); onda única de correção revisada limpa (15 de 15); figuras e animações do Manual refeitas; `test:all` 227/230 (`m70` e `m155` antigas, `m136` corrigida depois); dívida 5.62. Olho humano: Vendedores e o campo Vendedor no celular e no tema escuro, Comissões no Resultado, devolução com comissão; avisar a Agromax que os vendedores de hoje nasceram sem percentual (definir em Vendedores). Decisão pendente do usuário: comissão visível na ficha da venda para qualquer papel. **Encaixe de 14/12 (noite): aba Pagas no A pagar e Recebidas no A receber** (Q498; a Agromax não achava as contas pagas), spec [2026-12-14-emporio-abas-pagas-e-recebidas-design.md](../superpowers/specs/2026-12-14-emporio-abas-pagas-e-recebidas-design.md), branch `emporio-abas-pagas-recebidas`, SEM migração: roteiro novo `emporio-abas-pagas` provado nos dois sentidos, 7 roteiros do financeiro verdes, juiz Sonnet 9/10, dívida 5.63. **EM PRODUÇÃO após o merge de 14/12** (autorizado na conversa, fast-forward, sem migração). Olho humano: as abas no celular e no tema escuro. **B1 revisada pelo usuário em 14/12 (noite):** o XML do FSist (assinatura que não é a original) pode ser ACEITO por Dono, Gerente geral e Financeiro, com aviso, marca na nota e Histórico (revê a Q496); são os mesmos papéis que já abrem as Notas recebidas, então quem importa pode aceitar (Q499). Produtor rural: a nota costuma vir impressa ou nem vir, e a entrada é por Compras (Lançar compra), que já gera estoque; a B1 só aceita o XML emitido por CPF quando vier, testado com XML inventado, sem esperar XML real (Q500). Ordem: abas, depois B1 (com essas duas mudanças), depois B2, depois B3. Reunião e áudios de 14/12 em `docs/financeiro-emporio-14122026/novas-demandas+comissao-vendedor/` (fora do git). POP e CFOP da Agromax em `docs/financeiro-emporio-14122026/` (fora do git). Para a Agromax: 2 ou 3 XML reais (fora do git) e a lista de insumos.

0. Central do Milho (orientação entregue ao usuário em 16/11): cadastrar taxas do cartão e editar as vendas lançadas como fiado; converter os produtos de granel. Transcrição em `docs/financeiro-reuniao/` (fora do git). Contas PIX: a Agromax cadastra as contas PIX das lojas e do site (CNPJ, favorecido, onde vale) e define a padrão de cada loja. Franqueado: em produção desde 23/11, a Agromax testa (Caixa escolhe, devolução com crédito). A Agromax testa o custo único (contar, depois lançar a compra).
1. Na Agromax: criar a regra por apresentação (FRANQUIA) e editar e cancelar um orçamento real; conferir o boleto e o "Em nome de" numa venda real.
2. Na Agromax (usuário, pelas telas): Stone, taxas do mês, regra de dia útil e, se usar, a antecipação automática; confirmar as decisões do agente do cartão e do frete; responder o setor; decidir se o vendedor vê o líquido efetivo (2.63). Depois: Q239 a Q243; cenário de demonstração.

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

- 14/12 (noite, 3): B1 (notas recebidas pelo XML, FSist aceito com aviso, nota por CPF) em produção (ensaio, três migrações no Neon, merge e push autorizados na conversa).
- 14/12 (noite, 2): abas Pagas e Recebidas em produção (merge autorizado, sem migração); B1 com o FSist aceito por Dono, Gerente geral e Financeiro e o CPF sem esperar XML real.
- 14/12 (noite): Onda C (vendedor com comissão, crédito do franqueado fora do total, IE no impresso) em produção (ensaio, migração no Neon, merge e push autorizados na conversa).

- 02/12: termo "carimbo" fora da tela em produção (merge autorizado); OFX real do Bradesco lido (correção sem merge); respostas da Agromax registradas.
- 01/12 (3): fatia 2b-1 do Documento Mestre (desconto, encargos, vários meios, lote; Q412) em produção (migração e merge autorizados na conversa).
- 01/12 (2): Entrega 2a do Documento Mestre (baixa parcial, estorno, saldo negativo) em produção (migração e merge autorizados na conversa); plano da 2b.
- 01/12: Entrega 1 do Documento Mestre (empresa e centros de custo) em produção (migração e merge autorizados na conversa); auditoria e plano da Entrega 2a.
- 30/11: limpeza de `docs/` (segue no git; vídeos apagados); Documento Mestre do Empório: diagnóstico, desenho aprovado, roteiro e plano da Entrega 1, dívidas 2.78 a 2.97. Branch `ux-emporio`, sem merge, sem código.