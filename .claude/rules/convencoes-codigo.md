---
paths:
  - "src/**/*.ts"
  - "src/**/*.tsx"
  - "scripts/**/*.ts"
---
<!-- Carrega sozinho ao ler qualquer arquivo de codigo.
     Resgatado do CONTRIBUTING.md, apagado em 2026-08-18: era a unica coisa la
     que nao existia em nenhum outro lugar. O resto do arquivo repetia o
     CLAUDE.md em versao mais fraca, e ensinava o comando de teste errado. -->

## Convenções de código

- **TypeScript estrito.** Evite `any`; prefira tipar o retorno de funções
  públicas.
- **Nomenclatura:** modelos Prisma em PascalCase, campos em snake_case (espelham
  os contratos de API, que também usam snake_case).
- **Não adicione abstração, configuração ou tratamento de erro para casos que
  não existem.** Três linhas parecidas são melhores que uma abstração
  prematura. Se notar algo assim no código existente, é mais provável que exista
  um motivo (leia o comentário ou a spec) do que seja descuido.
- **Comentário é escrito para o agente que vai editar o arquivo depois**, e
  custa token em toda leitura. Só entra o que o código não mostra, em até três
  linhas, no ponto onde se erraria sem ele:

  | fica | sai |
  |---|---|
  | invariante ("a gaveta nunca fica negativa") | o que o nome, o tipo ou a linha de baixo já dizem |
  | armadilha, e o que quebra se mudar | história: data, onda, entrega, juiz, "antes era assim" |
  | contrato com outro arquivo, pelo NOME da função | número de linha, contagem, lista que envelhece |
  | unidade e sentido do nulo ("em centavos; nulo = sem empresa") | a mesma explicação repetida: fica num lugar só |
  | código da decisão (`Q589`, `C107`): `git grep` acha em `docs/` | o texto da decisão copiado da spec |

  Diga a regra em uma frase e ponha o código da decisão. JSDoc de função
  exportada tem uma linha, com o que a assinatura não diz. Ao editar uma função,
  enxugue os comentários dela. Faxina só de comentário se prova com
  `npm run so-comentarios`, que reprova se algum token de código mudou.

  Comentário é **afirmação verificável**: precisa estar certo hoje, e errado
  custa mais que nenhum. Na dúvida, confira o código e corrija ou apague.

## Testes

Toda mudança que adiciona ou altera um endpoint roda a suíte de isolamento
correspondente, e endpoint novo ganha cobertura. Os scripts em `scripts/`
chamam o route handler **diretamente**, com um `Request` construído, sem subir
servidor: criam dois tenants e confirmam que um nunca enxerga o dado do outro.

O comando exato, com a trava de banco local, está no `CLAUDE.md`. Não copie
comando de teste daqui: é assim que a versão errada se espalha.

## Commits

Mensagens curtas em português, girando em torno do **porquê**, não de uma lista
do que mudou linha a linha. O formato mais usado hoje é `Área: descrição`
(`Estoque: ...`, `Handoff: ...`).

## Deploy

**Não há ambiente de staging** além dos previews de PR: merge na `main` dispara
produção. É por isso que o invariante 7 exige autorização a cada vez.
