# Empório: plano de execução dos ajustes de 23/12

Desenho (manda sobre este plano): [2026-12-23-emporio-ajustes-23-12-design.md](../specs/2026-12-23-emporio-ajustes-23-12-design.md), Q539 a Q553.
Branch: `emporio-ajustes-23-12`, a partir da `main` `802bea1d`. Só local até 23/12, sem push.
Execução: skill `orquestrar-ondas`, agentes em `sonnet`; o subagente não commita.

**Pedido do usuário:** resolver com urgência, com agentes em paralelo e sem conflito, para lançar em 23/12
e ter o retorno da Agromax no dia seguinte. O prazo não é autorização: merge, push na `main` e migração no
Neon pedem um ok novo na conversa, cada um.

**CONCLUÍDO: em produção desde 23/12 (`ff4fac46`), com a migração aplicada no Neon antes do push.**

## Estado (atualize aqui a cada tarefa)

| tarefa | o que é | estado em 23/12 |
|---|---|---|
| T1 | A pagar: período, imprimir marcadas, loja inteira | commit `2fd6fba4`; `m252` e navegador verdes |
| T2 | ficha do fornecedor | commit `aa702ff6`; `m253` e navegador verdes |
| T10 | Vendas por período | commit `a3f45041`; `m254` e navegador verdes |
| T11 | busca por fornecedor no A pagar | commit `52547b19`; `m252` e navegador verdes |
| T9 | Estornar visível | commit `4f2a5d4b`; navegador verde |
| T4, T5 | leitor do CT-e; servidor do Corrigir lançamento | commit `835c3860`; `m256` e `m257` verdes; sem tela ainda |
| T3 | servidor do lançamento | commits `21ec8e47` (migração `20261223120000_emporio_uso_e_consumo`) e `97720bfa`; `m258` verde |
| T6, T8 | painel de lançar, bipar, ficha da nota e Corrigir lançamento | commit `2d4f17d5`; `m259` verde |
| T7 | CT-e no Importar, lista, aviso de frete já lançado | commits `97720bfa` e `2d4f17d5`; `m260` verde |
| Manual | destinos, corrigir, CT-e, bipar | commit `dfd2d33d` |
| juiz | sonnet sobre `9de678ca..dfd2d33d`: 8/10, pode publicar | achados 1 a 3 corrigidos em `3641f8dd` e na figura `nota-lancar`; 4 e 5 na dívida 5.71 |

**Segunda parte:** roteiro novo `emporio-notas-destinos` (o caso da Laiza de ponta a ponta) e `emporio-notas-b2` com 0
falhas no código final. Ensaio da migração em script no scratchpad (`m23/ensaio-migracao-notas.mjs`), provado nos dois
sentidos em banco local; no Neon, só com autorização. Ordem: ensaio, migração, merge, push.

**Primeiro grupo pronto para publicar até o commit `9de678ca`** (juiz sonnet 8/10, achados médios corrigidos, CI verde, sem
mudança de banco). Os commits seguintes são da segunda parte: eles têm migração e não podem subir antes dela.

Navegador, em 23/12: roteiros `emporio-contas-por-loja`, `emporio-fornecedor-ficha` e `emporio-vendas-periodo` com
0 falhas. Se toda página entrar em laço de recarga, é o cache do `next dev`: `npm run dev:parar` e religar.

## Fechar a Onda 1 (não mexe no banco)

1. Esperar T10 e T11. Se os agentes se perderem no resumo, a mudança deles está na árvore: conferir com
   `git status` e `git diff` antes de despachar de novo.
   - T10: `vendas/page.tsx`, `_components/vendas-filtro.tsx`, `emporio-vendas.ts`, a rota GET de `sales`,
     `docs/api/endpoints.ts`, a suíte `m254` e a linha dela no `package.json`.
   - T11: `financeiro/pagar/page.tsx`, `_components/contas-a-pagar.tsx`, a folha
     `imprimir/relatorio/[tipo]/page.tsx`, `contas-por-loja.ts`, `a-pagar-do-fornecedor.tsx`,
     `fornecedores/[id]/page.tsx`, a `m252` e o roteiro `emporio-contas-por-loja.py`.
2. Revisar o diff; rodar `tsc`, `lint`, `check`, `m252`, `m253`, `m254`, `m244`, `test:docs-api`,
   `test:isolation` e `textos-defasados`, com o banco local. Um commit por tarefa.
3. Navegador, um roteiro por vez: `npm run navegador -- emporio-contas-por-loja`. Olhar também:
   - A pagar: períodos, cartões e "Ver tudo", quadradinho parcial, "Imprimir marcadas" em 390 px, a folha;
   - ficha do fornecedor: as três seções, o selo longo no celular, papéis diferentes;
   - Vendas: período, quantidade e soma.
4. Pedir autorização para juntar a branch na `main` e enviar. Esse grupo pode subir sozinho, sem esperar as
   notas. Se a segunda parte já tiver commit na branch, subir só até o último commit da Onda 1.
5. Entregar a mensagem para a Agromax sobre A pagar, fornecedor e Vendas. Ela corrige a instrução "Hoje e
   Imprimir" enviada em 21/12, que não funcionava.

## Ondas 2 a 5 (só depois do ok ao desenho)

| onda | tarefa | agente | arquivos principais | depende de |
|---|---|---|---|---|
| 2 | T3 banco e servidor do lançamento (Q542 a Q544) | `servidor-dados`, depois `servidor-acao` | `schema.prisma`, migração, `emporio-notas.ts`, `nfe/destino.ts`, `nfe/lancamento.ts`, rota `launch` | ok |
| 2 | T4 leitor do CT-e, função pura (Q549) | `servidor-acao` | leitor novo na pasta `nfe`, ao lado de `ler-nfe.ts` | ok |
| 2 | T9 "Estornar" visível (Q550) | `tela-pagina` | aba Pagas e contas pagas do fornecedor | T2 e T11 commitadas |
| 3 | T5 Corrigir lançamento, servidor (Q548) | `servidor-acao` | action nova, separada de `emporio-notas.ts`, e a rota dela | T3 |
| 3 | T6 painel de lançar, bipar e ficha da nota (Q542 a Q547, Q551) | `tela-pagina` | `lancar-nota-form.tsx`, `notas-textos.ts`, `compras/notas/[id]/page.tsx` | T3 |
| 4 | T7 CT-e no Importar e na lista | `servidor-acao`, depois `tela-pagina` | `emporio-notas.ts`, importar e lista de notas | T3, T4, T6 |
| 4 | T8 botão Corrigir lançamento | `tela-pagina` | `nota-acoes.tsx` | T5, T6 |
| 5 | navegador, Manual, juiz independente | `prova-viva`, `prova-juiz` | | todas |

Na Onda 4, `compras/notas/[id]/page.tsx` interessa às duas tarefas: só a T7 mexe nele.

**Banco:** a migração da T3 é só aditiva (seção 5 do desenho). Ordem: Docker local, ensaio com ROLLBACK no
Neon, migração no Neon e só então o push. Ensaio, migração, merge e push são quatro autorizações.

**CT-e, o que o exemplo ensinou:** a raiz é `cteProc`; o tomador vem em `ide/toma3/toma` (0 é o remetente); a
assinatura é rsa-sha1 com `Reference URI` começando por `#CTe`; o valor está em `vTPrest`; as notas
transportadas, em `infDoc/infNFe/chave`. O fixture das suítes é inventado: o repositório é público.

**Pontos do código que a segunda parte muda:** `sugerirItens`, `lancarNotaAction`, `gravarNotaNaTx` e
`importarNotaAction` em `emporio-notas.ts`; `lancamento.ts` compara "mercadoria" e "bonificacao" à mão, e
Matéria-prima precisa entrar ali; `voltarNotaParaPendenteAction` só reabre a nota com tudo já cancelado;
`NotaDigitadaForm` já aceita `chaveInicial`, que serve ao Q551. Suítes vizinhas: `m233` e `m242`.
