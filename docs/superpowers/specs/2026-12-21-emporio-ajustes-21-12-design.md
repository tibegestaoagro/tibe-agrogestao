# Empório: ajustes pedidos pela Agromax em 21/12/2026

Material de origem fora do git, em `docs/ajustes-21122026/` (áudios, prints,
vídeos, XML e DANFE reais, proposta de máquinas usadas). Transcrição em
`docs/ajustes-21122026/transcricao.md`. Diagnóstico feito em 21/12 com leitura
de produção (só leitura) e com o leitor de NF-e do Tibé rodando sobre os XML
reais.

## 1. Diagnóstico

### 1.1 Centros de custo

**C-1. A Laiza não acha onde criar centro novo.** O "Novo subcentro" só aparece
ao clicar na linha da raiz ("Despesas" ou "Receitas"). Os nós 1.1 a 1.9 da Da
Mata são nós de sistema, que não aceitam filhos (`SYSTEM_NODE`). Ela pode criar
hoje pela raiz, mas a tela não mostra isso.

**C-2. Os nós de sistema da Da Mata foram renomeados para os grupos da
Agromax.** Conferido em produção em 21/12:

| código | nome atual | `system_key` (o que o sistema lança ali) | lançamentos |
|---|---|---|---|
| 1.1 | Compras e formação de estoque | `mercadorias` | 3 |
| 1.2 | Custos de produção | `frete` | 5 |
| 1.3 | Despesas operacionais | `taxas_cartao` | 2 |
| 1.4 | Despesas comerciais | `antecipacao` | 0 |
| 1.5 | Logística e transporte | `diferenca_caixa_falta` | 0 |
| 1.6 | Manutenção e conservação | `devolucoes` | 0 |
| 1.7 | Impostos e tributos | `tarifas_bancarias` | 1 |
| 1.8 | Despesas financeiras | `a_classificar` | 12 |
| 1.9 | Investimentos | `entre_empresas_pagar` | 1 |

O lançamento automático continua caindo no nó pela chave, então a DRE e o
Resultado mostram, por exemplo, a taxa de cartão como "Despesas operacionais".
A tela não diz em lugar nenhum o que o sistema lança em cada nó.

### 1.2 Notas recebidas

**N-1. Nenhuma nota foi importada em produção, em nenhuma conta.** Na Da Mata
há uma empresa só, com o CNPJ de exemplo 11.222.333/0001-81, e as 8 lojas
estão nela. As notas reais vêm para 14.847.482/0001-24 (Da Mata Sementes e
Veículos, Mirabela) e 05.671.783/0001-59 (Sementes Agro Max, Montes Claros).
Mesmo um XML original seria recusado com `NFE_OUTRO_CNPJ`. A correção do
cadastro é da Agromax, em Configurações > Empresas.

**N-2. "Falta o protocolo da Receita" é a mensagem errada.** Os XML baixados
por site de consulta (o da Valdomi, nota avulsa do SIARE, série 890; o da
Freios Turbo, pelo vídeo 3) trazem `protNFe` com `cStat` 100, mas não trazem a
`Signature` do emitente. Os elementos vêm em ordem fora do leiaute (`protNFe`
antes de `NFe`, `Id` e `versao` como elementos). `lerEstrutura` reprova a falta
da assinatura com `NFE_SEM_PROTOCOLO`.

**N-3. XML do FSist (Tracbel):** recusado sem aceite e lido com o aceite, como
desenhado (Q499). Destinatário é a Sementes Agro Max, então cai em N-1.

**N-4. A nota só no papel não tem entrada.** Notas recebidas só aceita XML.
Compras > Nova compra não guarda chave, número, série, natureza da operação nem
CFOP. O setor lança hoje no Linx com filial, conta, fornecedor, plano de
contas, itens com CFOP, frete e condição de pagamento (POP do Igor, fora do
git em `docs/financeiro-emporio-14122026/Igor-telas.pdf`).

**N-5. O bipar em Compras termina sem saída.** Com chave que não foi importada,
o painel diz "Nenhuma nota com esta chave chegou ao escritório" e não oferece o
que fazer.

**N-6. O certificado digital não é a causa.** A Laiza perguntou (áudio 7). As
causas são N-1 e N-2.

### 1.3 Máquinas usadas

**M-1.** Proposta nova da Agromax de 15/12 (`EMPORIO_Gestao_Maquinas_Usadas.md`,
fora do git): ficha individual por máquina, custo específico, peças e serviços
somando no custo, venda baixando pelo custo da máquina, central de máquinas.
O próprio documento a marca como "para aprovação, avaliação técnica e validação
contábil".

## 2. Decisões

| # | decisão |
|---|---|
| Q511 | **Centros de sistema renomeados: a Laiza conserta pela tela.** O agente não escreve dado da Da Mata. A tela ganha: botão "Novo centro" no topo (escolhe o tipo e onde fica); em todo nó de sistema, a finalidade ("O sistema lança aqui: ...") na árvore e no painel de editar; aviso ao renomear nó de sistema; botão "Voltar ao nome original". Depois do deploy, mensagem com o passo a passo para a Laiza. Decisão do usuário em 21/12/2026. |
| Q512 | **XML sem a assinatura do emitente entra como nota "não conferida", já preenchida.** Mesmo nível de confiança da nota digitada à mão. Pede aceite (os papéis que importam, como na Q499), marca a origem na nota, aparece com aviso na lista e na ficha e vai ao Histórico. Os `protNFe` e a chave continuam exigidos e conferidos entre si. Decisão do usuário em 21/12/2026. |
| Q513 | **Certificado digital A1 (buscar as notas na Receita) fica para depois**, frente própria. Decisão do usuário em 21/12/2026. |
| Q514 | **Máquinas usadas: só avaliação técnica e spec nesta rodada, sem código.** A implementação espera as frentes urgentes e a aprovação da Agromax e da contabilidade. Decisão do usuário em 21/12/2026. |
| Q515 | **A nota impressa entra em Notas recebidas, digitada** (respostas da Agromax nos áudios 3 e 4 e no vídeo 1 de 17/12, que fecham a Q507). Bipa ou digita a chave; a chave preenche CNPJ do emitente, número, série, modelo e mês. Campos: empresa, fornecedor, emissão, natureza da operação, itens com CFOP, quantidade, unidade e valor, frete, desconto, outras despesas, parcelas. Depois segue o mesmo "Lançar" das notas pelo XML (B2), sem duplicar regra. A chave é única na conta, como hoje. |
| Q516 | **O bipar em Compras sem nota oferece "Lançar esta nota à mão"**, com a chave preenchida, para quem pode lançar nota. Quem não pode lê a quem pedir. |
| Q518 | **A nota é reconhecida também pelo CNPJ da loja.** Conferido em produção em 21/12: as lojas da Da Mata têm os CNPJs reais (AGROMAX 05.671.783/0008-25, AGROMAX - MONTES CLAROS 05.671.783/0001-59, DA MATA SEMENTES 14.847.482/0001-24), e a única empresa tem o CNPJ de exemplo. Quando o destinatário da nota bate com o CNPJ de uma loja ativa, a nota entra na empresa dessa loja e chega ao "Lançar" com a loja já escolhida. O CNPJ da empresa continua valendo. A recusa `NFE_OUTRO_CNPJ` lista também os CNPJs das lojas. Pedido do usuário em 21/12/2026 (a Laiza esperava isso no áudio 2). Entra na F2a, sem migração se a loja puder ser guardada na nota pendente com a coluna que já existe. |
| Q517 | **A recusa `NFE_OUTRO_CNPJ` lista as empresas da conta com o CNPJ de cada uma** e diz onde corrigir (Configurações > Empresas), para o CNPJ de exemplo ficar evidente. |
| Q519 | **Transportadora e observação na nota, todas opcionais** (resposta da Laiza à pergunta 3, decidida pelo usuário em 21/12/2026). Transportadora: nome, CNPJ ou CPF, e quem paga o frete (as seis modalidades do `modFrete`). Observação: anotação livre da Agromax, que dá para editar na ficha a qualquer momento, em toda nota (importada ou digitada, em qualquer situação). As "Informações complementares" impressas na nota (`infAdFisco` e `infCpl`) aparecem à parte, só para leitura, e só na nota importada. Na nota importada por XML, a transportadora e as informações complementares vêm do arquivo. **Nenhum desses campos é obrigatório**, em nenhuma origem. Entra na F2b, na mesma migração. |

## 3. Frentes

| frente | itens | migração | branch |
|---|---|---|---|
| F1. Centros de custo | C-1, C-2 (Q511) | não | `emporio-centros-21-12` |
| F2a. Notas, parte rápida | N-1 (Q517), N-5 (Q516, só a saída para quando a F2b existir: até lá, mensagem que aponta o caminho), mensagem certa de N-2 | não | `emporio-notas-21-12` |
| F2b. Nota não conferida | N-2 (Q512), N-4 (Q515), N-5 (Q516) | sim | `emporio-notas-21-12` (depois da F2a) |
| F3. Máquinas usadas | M-1 (Q514) | não, só `docs/` | `emporio-maquinas-estudo` |

F1 e F2 mexem em arquivos separados e rodam em paralelo (F2 num worktree
próprio). F2a e F2b dividem arquivos e correm em sequência. Só a F2b muda o
schema.

## 4. Contrato (costura 1)

### F1

Sem rota nova: o "Novo centro" usa a criação que já existe (`parent_id`,
`name`). Os nomes de finalidade de cada `system_key` ficam num mapa só, usado
pela árvore, pelo painel de editar e pelo Manual.

### F2a

- `NFE_SEM_ASSINATURA` (422, campo `file`): o XML tem `protNFe` mas não tem a
  `Signature` do emitente. Até a F2b, a mensagem explica que o arquivo não é o
  original do fornecedor (foi remontado por site de consulta) e diz o que
  fazer. A F2b acrescenta `details.pode_aceitar: true`.
- `NFE_SEM_PROTOCOLO` fica só para a falta real de `protNFe`.
- `NFE_OUTRO_CNPJ`: `details.empresas: [{ nome, documento }]`.

### F2b (o plano fixa o resto, antes de codificar)

- `EmporioReceivedInvoice.origin`: `xml_assinado` (padrão, todas as notas de
  hoje), `xml_sem_assinatura`, `digitada`.
- `xml`, `sha256`, `file_name` e `protocol` passam a opcionais; o servidor
  exige os quatro quando a origem é XML.
- `operation_nature` (texto, opcional): natureza da operação (`natOp` no XML).
- Importar com `aceitar_sem_assinatura: true` aceita N-2.
- Nota digitada: `POST received-invoices/manual` (nome final no plano), com os
  campos da Q515.

## 5. Fora desta rodada

Certificado A1 (Q513); nota digitada que recebe o XML depois e vira conferida;
máquinas usadas em código (Q514).
