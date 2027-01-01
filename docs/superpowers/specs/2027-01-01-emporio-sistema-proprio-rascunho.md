# Empório como sistema próprio: rascunho das decisões

Conversa de 01/01/2027. Rascunho: ainda não é o desenho aprovado. Este repositório é público, então não entram aqui
dados do servidor, da cliente nem credenciais.

## Decidido pelo usuário

- O Empório sai do Tibé e vira um sistema independente (ERP), em repositório novo, a passos largos.
- Stack: Nuxt com Vue e PostgreSQL, em servidor próprio com Coolify. Sem Neon.
- Uso pelo grupo da cliente, multi-tenant: cada empresa num tenant, com outras podendo entrar depois.
- Painel de controle simples: lista das empresas, dados de cada uma e cadastro de novas.
- Um login por pessoa, também para quem trabalha em mais de uma empresa (a praticidade do usuário final vem primeiro).
- Depois do login, quem tem mais de uma empresa vê uma tela de seleção. Escolhida a empresa, vê só os módulos a que tem
  acesso. O ícone da pessoa traz: trocar de empresa, perfil, senha e sair.
- A equipe é cadastrada dentro de cada empresa. Quem passa a trabalhar em outra é promovido ao acesso de grupo e
  mantém a função que já tinha.

## Proposto, ainda sem resposta do usuário

- Repositório novo privado; a loja começa em 04/01 no sistema atual e a virada vem depois de um ensaio com os mesmos dados.
- Cada acesso é um par empresa e função. Um acesso só: entra direto, sem seleção e sem "Trocar de empresa".
- Na tela, "empresa" é o tenant; a matriz e as filiais de dentro aparecem como CNPJ.
- Limite por CNPJ dentro da empresa, além do limite por loja que já existe.
- Trocar de empresa volta ao Início; nome e cor da empresa fixos no topo; nenhuma tela soma empresas por enquanto.
- O Dono de uma empresa não troca a senha de quem também acessa outra: a própria pessoa troca, por e-mail.
- O painel de controle fica só com a Pleno Digital.
- Backup do banco fora do servidor, com restauração testada, como condição para a virada.

## Medido em 01/01/2027

- Empório: cerca de 144 mil linhas (75 mil de regra, 66 mil de tela), 268 rotas, 224 suítes, 110 roteiros, 53 tabelas
  próprias de 141. Dos 170 arquivos de regra, 2 dependem do Next (`emporio-maquinas-anexos.ts` e
  `loja-do-topo-servidor.ts`), então a regra e a maior parte das suítes podem ir quase como estão.
- Tabelas que os dois sistemas usam: financeiro, lojas, contas bancárias, estoque, produtos e usuários.
- Hoje `User.email` é único no sistema e pertence a um tenant só: a base do login muda.

## Próximo passo

Apresentar os caminhos da mudança, com recomendação; depois o desenho completo, o plano e só então código.
