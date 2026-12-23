# Meu Empório: limpeza dos grupos 1, 2 e 3 (plano de implementação)

> **Para quem executa:** SUB-SKILL: superpowers:subagent-driven-development, com a formação de ondas de
> `orquestrar-ondas`. Passos com `- [ ]`.

**Objetivo:** corrigir os defeitos conhecidos que mexem com dinheiro ou travam alguém (grupo 1), os que incomodam
(grupo 2) e deixar verdes os testes antigos vermelhos (grupo 3), sem mudar o banco.

**Arquitetura:** cada defeito é corrigido num lugar só (o cálculo da nota, a transação serializável, o relatório, o
período da URL). As tarefas de uma onda não dividem arquivo. A sessão principal commita, registra suíte no
`package.json` e prova no navegador.

**Stack:** Next.js 16, Prisma 7, Zod 4, suítes `tsx`, roteiros browser-harness.

**Origem:** lista aceita pelo usuário em 23/12/2026. Não há spec separada: as decisões estão aqui (Q563 a Q570).
Branch `emporio-limpeza-23-12`, a partir de `04986a2c`.

**Fora, por decisão do usuário:** centro de custo por item da nota, nota vinda da Receita, agente do WhatsApp e as
conferências no uso real.

## Decisões

| # | Decisão |
|---|---|
| Q563 | Item da nota fora do total (`in_total` false, o brinde) nunca entra no a pagar. Como despesa ou uso e consumo, vale zero. Como mercadoria ou matéria-prima, o servidor recusa e manda escolher Bonificação. |
| Q564 | "Aplicar a todos os itens" com mercadoria ou matéria-prima põe o item fora do total em Bonificação. Com despesa ou uso e consumo, copia a escolha. |
| Q565 | O conflito de gravação espera um tempo curto e sorteado antes de tentar de novo, em até 8 tentativas, para toda action. (Eram 6 no plano: com a máquina carregada, 1 de 30 vendas ainda falhou.) |
| Q566 | O relatório do turno ganha Compras, Estornos e Outros. As linhas do papel somam o esperado. |
| Q567 | Data inexistente em Compras é recusada com o campo. A data só com o dia grava ao meio-dia de Brasília. |
| Q568 | No período "Escolher", as duas datas são obrigatórias, e invertidas são postas em ordem. |
| Q569 | A miniatura da máquina vem reduzida (lado maior 320 px). Se a redução falhar, vem o arquivo original. |
| Q570 | Cada suíte de nota usa o próprio certificado de teste. Os cenários de navegador seguem com o arquivo fixo. |

## Regras gerais

- Sem migração. Uma tarefa que pareça pedir uma para e avisa.
- Regra em `src/lib/actions` e `src/lib/emporio`; rota fina; ordem action, rota, tela. `tenant_id` nunca vem do client.
- Sem travessão. Nada com escape por heredoc. Frases em português simples; dinheiro em `R$ 1.234,56`.
- Repositório público: nenhum dado da cliente em código, teste ou commit.
- Banco e Redis locais, com as duas URLs inline. Teste novo é visto falhar antes da correção.
- Subagente não commita, não mexe em `package.json`, `endpoints.ts`, `dividas.md` nem Manual, e roda a suíte nova por
  `npx tsx scripts/<arquivo>`.
- Suítes de nota: uma por vez até a T8 entrar. Roteiros de navegador: um por vez, com `src/` parado.
- Merge, push na `main` e deploy pedem autorização nova na conversa.

## Pontos de revisão (cada um tem teste na tarefa citada)

1. Nota só com brindes, à vista: não nasce conta nem pagamento de R$ 0,00 (T1).
2. Erro de regra dentro da transação (estoque insuficiente): não é repetido (T2).
3. Turno com compra paga da gaveta e estornada no mesmo turno: as duas linhas aparecem e a soma fecha (T3).
4. Página salva nos favoritos com datas invertidas: mostra o período certo, e não "tudo" (T5).
5. Foto que o servidor não consegue reduzir, ou PDF: a ficha continua abrindo e o arquivo inteiro continua igual (T6).

## Ondas

| onda | tarefas | por que juntas |
|---|---|---|
| 1 | T1, T2, T3, T4, T5 | arquivos separados; é o que a Agromax sente |
| 2 | T6, T7, T8 | T7 mexe em suítes que a T3 usa como regressão; a T8 roda as suítes de nota da T1 |
| 3 | T9 | roteiros exigem `src/` parado |
| 4 | T10 | prova final, juiz e papelada |

---

## Onda 1

### T1: brinde fora do total da nota

**Agente:** servidor-acao (sonnet) · **Depende-de:** nenhuma
**Arquivos:** `src/lib/emporio/nfe/lancamento.ts`, `src/lib/actions/emporio-notas.ts`,
`src/app/(dashboard)/emporio/compras/notas/_components/nota-lancamento.ts`,
`src/app/(dashboard)/emporio/compras/notas/_components/lancar-nota-form.tsx`,
`scripts/m262-emporio-nota-brinde.test.ts` (nova)

**Contrato:** `aplicarATodos(linhas, origem, foraDoTotal: ReadonlySet<number>)`. `calcularLancamento` mantém a
assinatura; o item fora do total entra com valor zero em `a_pagar_cent`, compra e despesa. A recusa é 422
`VALIDATION_ERROR` no caminho `items.<i>.destination`: "O item N não entra no total da nota. Escolha Bonificação."

- [ ] Suíte, vista falhar. Nota de 2 itens: um de R$ 100,00 dentro do total e um de R$ 30,00 fora:
  - os dois como uso e consumo, à vista: a pagar R$ 100,00 e um pagamento de R$ 100,00;
  - a mesma, a prazo, com a parcela de R$ 100,00 da nota: lança (hoje recusa);
  - o brinde como matéria-prima: 422 com a frase acima, e nada gravado;
  - o brinde como Bonificação: entra no estoque e a pagar R$ 100,00;
  - nota só com brindes, à vista: nenhuma conta nem movimento de R$ 0,00;
  - `aplicarATodos` com matéria-prima: o brinde fica em Bonificação; com uso e consumo: copia escolha e classe.
- [ ] Corrigir o cálculo, a recusa na action, a cópia e a chamada no formulário (o conjunto sai de `in_total`).
- [ ] Rodar em série `m232`, `m233`, `m242`, `m257`, `m258`, `m261` e a nova: verdes.

### T2: vendas ao mesmo tempo

**Agente:** servidor-acao (sonnet) · **Depende-de:** nenhuma
**Arquivos:** `src/lib/financial.ts`, `scripts/m263-emporio-vendas-simultaneas.test.ts` (nova)

**Medido em 23/12 no banco local:** 5 vendas ao mesmo tempo, 12 de 30 falharam com P2034 na linha de `EmporioCounter`.

**Contrato:** `runSerializableTenantTransaction` mantém a assinatura; `maxAttempts` passa de 3 para 8. Antes da
tentativa seguinte, espera sorteada entre 0 e `min(50 * 2^(tentativa-1), 800)` ms. Só `isSerializableConflict` repete.

- [ ] Suíte, vista falhar: 6 rodadas de 5 vendas simultâneas na mesma loja. As 30 gravam, com 30 números diferentes e o
  estoque baixado 30 vezes. Uma operação que lança outro erro é chamada uma vez só. Uma que sempre conflita é chamada
  8 vezes e devolve o conflito.
- [ ] Implementar. Rodar a suíte 3 vezes seguidas: verde nas 3.
- [ ] Regressão: `m79`, `m141` e `test:isolation`.

### T3: relatório do turno fecha a conta

**Agente:** servidor-acao (sonnet) · **Depende-de:** nenhuma
**Arquivos:** `src/lib/actions/emporio-relatorio-turno.ts`,
`src/components/emporio/impresso/relatorio-turno-a4.tsx`, `src/components/emporio/impresso/relatorio-turno-cupom.tsx`,
`scripts/m264-emporio-relatorio-turno-fecha.test.ts` (nova)

**Contrato (aditivo):** `compras_dinheiro: number` (saídas de `pagamento_compra`), `estornos_dinheiro: number`
(`estorno_baixa`, entrada menos saída, pode ser negativo) e `outros_dinheiro: number` (entrada menos saída de toda
origem da gaveta sem linha própria no papel). "Outros" sai da lista de origens, e nunca da diferença para o esperado:
calculado pela diferença, ele esconderia o defeito. No papel, Compras e Estornos ficam depois de Despesas, com a mesma
regra das outras linhas; Outros só aparece quando não é zero.

- [ ] Suíte, vista falhar: turno com venda em dinheiro, despesa, compra paga da gaveta, estorno dessa compra, pagamento
  de comissão e sangria. Conferir cada campo e que troco inicial, entradas e saídas somam `esperado`.
- [ ] Um caso percorre todas as origens de `CashMovementOrigin` e reprova a que não esteja numa linha nem em Outros.
- [ ] Implementar a action e os dois papéis. Regressão: `m92`, `m145`, `m207`, `m219`.

### T4: data em Compras e fornecedor arquivado

**Agente:** servidor-acao (sonnet) · **Depende-de:** nenhuma
**Arquivos:** `src/app/api/v1/emporio/purchases/route.ts`, `src/lib/actions/emporio-despesas.ts`,
`scripts/m265-emporio-compra-data.test.ts` (nova)

- [ ] Suíte, vista falhar, pela rota: `purchased_at` "2026-02-31" responde 422 no campo; "2026-12-10" à vista grava a
  compra e o pagamento no dia 10 de Brasília; data com hora continua aceita. O mesmo para os vencimentos das parcelas,
  se usarem o schema `data` da rota.
- [ ] Trocar o schema próprio por `diaOuInstante` (`src/lib/emporio/rota.ts`) e aplicar `aoMeioDia` só ao que veio sem
  hora.
- [ ] Fornecedor arquivado em `lerDestinatarioDaFixa` e na troca de quem recebe: 422 "Esse fornecedor está arquivado:
  desarquive em Fornecedores.", no mesmo campo de hoje. O que não existe continua 404. Um caso de cada na suíte.
- [ ] Regressão: `m79`, `m141` e as suítes de conta fixa e de quem recebe (achar por `DESTINATARIO_OBRIGATORIO`).

### T5: período "Escolher"

**Agente:** tela-pagina (sonnet) · **Depende-de:** nenhuma
**Arquivos:** `src/lib/emporio/periodo.ts`, `src/app/(dashboard)/emporio/_components/periodo-filtro.tsx`,
`src/app/(dashboard)/emporio/vendas/page.tsx`, `scripts/m266-emporio-periodo-da-url.test.ts` (nova)

- [ ] Suíte, vista falhar: `periodoDaUrl` com datas invertidas devolve as duas em ordem; com uma só, ou inválida,
  continua Este mês. `conferirPeriodo` (API) continua recusando invertidas.
- [ ] No formulário, `required` nos dois campos sempre. Voltar a "sem período" já tem o botão próprio (`rotuloVazio`).
- [ ] Vendas passa a usar `periodoDaUrl` quando vier `de` ou `ate`; sem nenhum, continua "Todas".
- [ ] Conferir as outras telas que usam `rotuloVazio` e relatar qual delas ainda ignora a data em silêncio.
- [ ] Regressão: achar as suítes que importam `periodo.ts` e rodá-las.

**Fim da onda 1 (sessão principal):** registrar as suítes no `package.json`, um commit por tarefa, revisão de cada uma
(sonnet), `tsc`, `lint`, `check`.

---

## Onda 2

### T6: miniatura da foto da máquina

**Agente:** servidor-acao (sonnet) · **Depende-de:** onda 1
**Arquivos:** `src/lib/actions/emporio-maquinas-anexos.ts`,
`src/app/api/v1/emporio/used-machines/[id]/attachments/[attachmentId]/route.ts`,
`src/app/(dashboard)/emporio/maquinas-usadas/_components/anexos.tsx`,
`scripts/m267-emporio-maquina-miniatura.test.ts` (nova)

**Contrato:** `GET .../attachments/:attachmentId?size=thumb` devolve WebP com lado maior de 320 px, na orientação certa
da câmera, com `Cache-Control: private, max-age=86400`. Sem `size`, nada muda. Permissão e isolamento são os mesmos da
leitura de hoje. PDF, formato não suportado ou erro na redução: devolve o original, com o cabeçalho de hoje. A
biblioteca é `sharp`, que já vem com o Next; a sessão principal a declara no `package.json` antes da onda, na versão
instalada.

- [ ] Suíte, vista falhar: imagem de 2000 x 1000 vira 320 x 160; foto com EXIF girado sai em pé; PDF e bytes quebrados
  voltam inteiros; outro tenant recebe 404.
- [ ] Implementar. A lista usa a miniatura; abrir a foto usa o arquivo inteiro. Regressão: `m250`
  e `isolation`.

### T7: suítes com data que vence

**Agente:** prova-suite (sonnet) · **Depende-de:** onda 1 (T3)
**Arquivos:** as suítes `scripts/m155-*`, `scripts/m183-*`, `scripts/m164-*` e `scripts/m207-*`

- [ ] `m183` (linha 235): o dia 20 fixo cai fora da janela de 31 dias. Calcular a data a partir de hoje.
- [ ] `m155`: três afirmações falham, com R$ 100,00 a mais em 15/02/2027. Achar a causa antes de mexer; se o defeito for
  do sistema, parar e relatar.
- [ ] `m164` (linha 112) e `m207` (linhas 169 e 257): das 21h à meia-noite, o dia UTC já é o seguinte. Usar o dia de
  Brasília.
- [ ] Provar as quatro com o relógio de hoje e com ele em 23h e no dia 31 (relógio falso só no processo do teste).

### T8: certificado de teste por suíte

**Agente:** prova-suite (sonnet) · **Depende-de:** T1
**Arquivos:** `scripts/_nfe-de-teste.ts`, `src/lib/emporio/nfe/certificado.ts`, `.gitignore`, os seis
`scripts/_cenario-emporio-notas-*.ts` e `_cenario-emporio-a-vista.ts` que instalam o certificado

**Contrato:** `carregarPacoteIcp` lê o caminho de `TIBE_ICP_TESTE` e, sem ela, o arquivo fixo. **Em produção continua
sem ler nenhum dos dois**, e essa guarda vem antes da leitura da variável. `instalarPkiDeTeste` cria
`.tibe-icp-teste-<pid>.pem` e define a variável no processo; `instalarPkiDoServidor` (nova, para os cenários) grava o
arquivo fixo que o `next dev` lê. O `.gitignore` cobre `.tibe-icp-teste*.pem`.

- [ ] Caso novo na `m226`: com `NODE_ENV=production` e a variável definida, o certificado de teste não é aceito.
- [ ] Implementar e rodar as suítes de nota em 3 processos ao mesmo tempo: verdes, e nenhum `.pem` sobra.

---

## Onda 3

### T9: os oito roteiros vermelhos

**Agente:** prova-viva (sonnet), um só, em série · **Depende-de:** ondas 1 e 2 commitadas
**Arquivos:** `scripts/navegador/emporio-{romaneio,financeiro-credito,relatorios-exportacao,itens,titulos-e-previsao,financeiro-projecao,fluxo-e-recorrentes,dre}.py`
e os cenários que eles declaram no cabeçalho

| roteiro | causa registrada | conserto |
|---|---|---|
| romaneio, financeiro-credito | cenário sem vendedor cadastrado | cadastrar no cenário, como no `financeiro-acordo` |
| relatorios-exportacao | a linha do canal tem 5 células | esperar as 5 |
| itens | aba Estoque entre Itens e DRE | esperar a ordem atual |
| titulos-e-previsao | a lista repete a conta do cliente; resto "Tp Mensalidade" | limpar o resto; conferir se a repetição é defeito da tela |
| financeiro-projecao, fluxo-e-recorrentes | empresas de teste ficam ativas | o cenário arquiva as que cria |
| dre | não registrada | achar a causa primeiro |

- [ ] Antes de trocar um texto esperado, confirmar no desenho ou no `git log` que a mudança foi intencional. Se não foi,
  o defeito é da tela: parar e relatar.
- [ ] Cada roteiro passa duas vezes seguidas, e o `financeiro-acordo` passa depois dos dois que deixavam empresa ativa.

---

## Onda 4

### T10: prova final e fechamento

**Quem:** sessão principal · **Depende-de:** todas

- [ ] `/docs/api`: o parâmetro `size`, os três campos do relatório e o texto de `seller_id` ao faturar orçamento.
- [ ] Manual: brinde da nota e linhas novas do relatório do turno, com as figuras que mudaram.
- [ ] Casos novos nos roteiros: brinde com "Aplicar a todos" (`emporio-notas-destinos`), datas invertidas
  (`emporio-vendas-periodo`), relatório com compra e estorno, miniatura (`emporio-maquinas-anexos`).
- [ ] Roteiros das áreas tocadas (notas, caixa, vendas, compras, máquinas), um por vez.
- [ ] `tsc`, `lint` sem aviso, `check`, `docs-api`, `isolation`, `textos-defasados`, suíte inteira.
- [ ] Juiz independente (`prova-juiz`, sonnet) com este plano e o range. Corrigir o que proceder.
- [ ] `dividas.md`: tirar o que foi resolvido e o que venceu (`m70`, "envio real de anexo", os dois Importantes da
  5.59). O que fica ganha o motivo.
- [ ] Handoff, push da branch, CI verde. Pedir ao usuário autorização de merge e push. Mensagem curta para a Laiza.

## Dívidas que ficam, com o motivo

- Dependem da Agromax: centro por item, certificado digital, número novo do agente, IE da loja "MG".
- Pedem olho humano ou aparelho: câmera, HEIC e as telas em produção com login.
- Aceitas por decisão: estornar pagamento já conferido com o banco e as 3 compras antigas de outra conta sem registro
  da saída do dinheiro.
