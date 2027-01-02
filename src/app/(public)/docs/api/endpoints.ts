import type { Endpoint } from "@/components/public/endpoint-card";

/**
 * Catálogo dos endpoints exibidos em /docs/api.
 *
 * Vive separado da página (auditoria de 2026-08-04) porque é DADO, não UI:
 * ocupava 1007 das 1057 linhas do componente, que era o maior arquivo
 * autoral do projeto. Separado, a página fica com o que ela de fato faz
 * (renderizar) e este arquivo vira o lugar óbvio de editar quando uma rota
 * muda.
 *
 * `scripts/docs-api-completeness.test.ts` compara esta lista com os
 * `route.ts` reais e falha se uma rota nova ficar sem documentação.
 */
export type Group = { title: string; note?: string; endpoints: Endpoint[] };

export const GROUPS: Group[] = [
  {
    title: "Autenticação e conta",
    note: "Login não é uma rota /api/v1 própria: usa o fluxo padrão do NextAuth (signIn(\"credentials\", {...}) no client, contra /api/auth/callback/credentials). A sessão resultante carrega tenant_id e role.",
    endpoints: [
      {
        method: "POST",
        path: "/api/v1/signup/start",
        auth: "Público",
        description: "Etapa 1 do cadastro verificado. NÃO cria conta: valida, checa duplicidade de documento/email contra os dados reais, abre um cadastro pendente e dispara o código de WhatsApp. O identificador do cadastro volta em cookie httpOnly (`tibe-signup`), nunca no corpo. Sem senha: ela é gerada no fim e enviada pelos canais verificados. `utm_source`/`utm_medium`/`utm_campaign` são opcionais (first-touch, ver `src/lib/utm.ts`): persistidos no `Tenant` quando o cadastro conclui.",
        request: `{
  "company_name": "Fazenda Boa Vista",
  "owner_name": "Maria Silva",
  "owner_email": "maria@fazendaboavista.com.br",
  "document": "12345678000199",
  "phone": "22999990000",
  "plan": "fazenda",
  "utm_source": "google",
  "utm_medium": "cpc",
  "utm_campaign": "lancamento"
}`,
        response: `201
{ "data": { "state": { "whatsapp_verified": false, "email_verified": false, "phone_masked": "5522*****0000", "email_masked": "ma****@fazendaboavista.com.br", "current_step": "whatsapp", "allow_edit_after_seconds": 120 } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/signup/verify",
        auth: "Público (cookie do cadastro pendente)",
        description: "Confirma o código de 6 dígitos de um canal (WhatsApp primeiro, email depois). Quando o SEGUNDO canal é confirmado, o Tenant (trial de 14 dias) e o User owner são criados, a senha temporária é enviada pelos dois canais e devolvida aqui para o login automático. Código errado, expirado ou ausente devolvem o mesmo `INVALID_CODE`; o código expira em 10 minutos e aceita no máximo 5 tentativas. Duas formas de resposta: confirmar o PRIMEIRO canal devolve `completed: false` com o estado atualizado (mesmo formato de `GET /signup/state`); confirmar o SEGUNDO devolve `completed: true` com a credencial.",
        request: `{ "channel": "whatsapp", "code": "123456" }`,
        response: `200 (1º canal)
{ "data": { "completed": false, "state": { "whatsapp_verified": true, "email_verified": false, "current_step": "email", "...": "..." } }, "meta": {} }

200 (2º canal, conta criada)
{ "data": { "completed": true, "email": "maria@fazendaboavista.com.br", "temp_password": "Xy9k2Qmz" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/signup/resend",
        auth: "Público (cookie do cadastro pendente)",
        description: "Reenvia o código e, com `destination`, corrige o número ou o email antes de reenviar. Só vale para canal ainda não confirmado. Limitado por destino e por origem: a rota dispara mensagem sem login, então sem limite viraria ferramenta de perturbação.",
        request: `{ "channel": "whatsapp", "destination": "22988887777" }`,
        response: `200
{ "data": { "whatsapp_verified": false, "current_step": "whatsapp", "...": "..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/signup/state",
        auth: "Público (cookie do cadastro pendente)",
        description: "Estado das etapas do cadastro em andamento, usado pelas páginas para renderizar o passo certo na retomada. Devolve `SIGNUP_EXPIRED` (410) quando o cadastro venceu.",
        response: `200
{ "data": { "whatsapp_verified": true, "email_verified": false, "current_step": "email", "...": "..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/auth/change-password",
        auth: "Sessão (sem guard de módulo/cobrança)",
        description: "Troca OBRIGATÓRIA da senha temporária, no primeiro acesso. Não pede a senha atual de propósito: quem chega aqui acabou de provar posse dos canais (cadastro verificado) ou digitou a temporária no login. Zera `must_change_password` e exige senha forte (8+ caracteres, maiúscula, número e símbolo).",
        request: `{ "new_password": "MinhaSenha1!" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/auth/change-password-self",
        auth: "Sessão (sem guard de módulo/cobrança)",
        description: "Troca VOLUNTÁRIA da própria senha, a qualquer momento. Aqui a senha atual É exigida: o cenário é uma sessão aberta num computador destravado. Disponível para qualquer papel, não só Owner/Admin.",
        request: `{ "current_password": "SenhaAtual1!", "new_password": "MinhaSenha1!" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/tenant/profiles",
        auth: "Sessão · OWNER/ADMIN",
        description: "Ativa (ou reativa) um perfil de negócio do tenant. Idempotente. Ativar 'fazenda' provisiona o catálogo padrão de vacinas.",
        request: `{ "profile_type": "fazenda" }`,
        response: `201
{ "data": { "id": "cl...", "profile_type": "fazenda", "active": true, "created_at": "2026-07-10T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/tenant",
        auth: "Sessão · qualquer papel",
        description: "Dados cadastrais do tenant (nome, documento, telefone, email). Leitura liberada pra qualquer papel, inclusive VISUALIZADOR: usado pelo aplicativo mobile pra mostrar o nome da fazenda na tela Início.",
        response: `200
{ "data": { "id": "cl...", "name": "...", "document": "...", "phone": "...", "email": "..." }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/tenant",
        auth: "Sessão · usuarios:write",
        description: "Edita dados cadastrais do tenant (nome, documento, telefone, email).",
        request: `{ "name": "Fazenda Boa Vista LTDA", "document": "12345678000199", "phone": "22999990000", "email": "contato@fazendaboavista.com.br" }`,
        response: `200
{ "data": { "id": "cl...", "name": "...", "document": "...", "phone": "...", "email": "..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Recuperação de senha",
    note: "3 etapas, todas SEM sessão (usuário esqueceu a senha, por natureza). Só para User de tenant, não para PlatformUser.",
    endpoints: [
      {
        method: "POST",
        path: "/api/v1/password-reset/request",
        auth: "Público",
        description: "Pede um código de recuperação por email ou WhatsApp. Resposta sempre `{ requested: true }`, exista ou não a conta (proteção contra enumeração). Limitado por email (3/hora).",
        request: `{ "email": "maria@fazendaboavista.com.br", "channel": "whatsapp" }`,
        response: `200
{ "data": { "requested": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/password-reset/verify",
        auth: "Público",
        description: "Valida o código de 6 dígitos (expira em 10 minutos, máximo 5 tentativas). Código errado e conta inexistente devolvem o mesmo `INVALID_CODE`. Sucesso devolve `reset_id`, exigido pela etapa seguinte.",
        request: `{ "email": "maria@fazendaboavista.com.br", "code": "123456" }`,
        response: `200
{ "data": { "reset_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/password-reset/confirm",
        auth: "Público (posse do `reset_id` verificado)",
        description: "Define a nova senha. Exige `reset_id` com `verified_at` preenchido e `consumed_at` nulo (uso único). Zera `must_change_password` e exige senha forte (8+ caracteres, maiúscula, número e símbolo).",
        request: `{ "reset_id": "cl...", "new_password": "MinhaSenha1!" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/auth/token",
        auth: "Público (é o passo que cria a identidade)",
        description:
          "Login do aplicativo por email e senha, devolvendo o par access + refresh. Roda sem sessão por natureza, como as rotas de recuperação de senha. Não aplica o gate de sessão de propósito: quem tem senha temporária precisa autenticar para conseguir trocá-la, e as rotas de negócio seguem barradas pelo guard(). O rate limit é aplicado ANTES da busca pelo usuário, para não diferenciar conta inexistente de senha errada nem pelo erro nem pelo tempo de resposta.",
        request: `{ "email": "maria@fazenda.com.br", "password": "..." }`,
        response: `200
{ "data": { "access_token": "...", "refresh_token": "...", "expires_in": 900, "user": { "id": "cl...", "name": "Maria", "email": "maria@fazenda.com.br", "role": "OWNER" } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/auth/token/refresh",
        auth: "Público (posse do refresh token)",
        description:
          "Troca o refresh por um par novo. Uso único: o token apresentado é invalidado na troca (rotação), então um refresh capturado e reusado depois falha. Só o hash do refresh é persistido, nunca o token em claro.",
        request: `{ "refresh_token": "..." }`,
        response: `200
{ "data": { "access_token": "...", "refresh_token": "...", "expires_in": 900 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/auth/token/revoke",
        auth: "Público (posse do refresh token)",
        description: "Invalida o refresh token informado. Usado no logout do aplicativo, em melhor esforço: o app limpa a sessão local mesmo se esta chamada falhar.",
        request: `{ "refresh_token": "..." }`,
        response: `200
{ "data": { "revoked": true }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/auth/profile",
        auth: "Sessão (qualquer papel)",
        description:
          "O próprio usuário renomeia a si mesmo. Sem guard() de módulo nem checagem de cobrança de propósito: editar o próprio nome não é privilégio de papel nem deve ser bloqueado por inadimplência.",
        request: `{ "name": "Maria Silva" }`,
        response: `200
{ "data": { "id": "cl...", "name": "Maria Silva" }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Usuários",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/users",
        auth: "Sessão · usuarios:read",
        description: "Lista os usuários do Tibé da conta: quem não tem função no Empório, mais o Dono (Q190; a equipe do Empório fica em `/api/v1/emporio/team`). `meta.seats` traz o uso de assentos do plano (usuários do Tibé ativos contra o limite).",
        response: `200
{ "data": [{ "id": "cl...", "name": "...", "email": "...", "phone": "...", "role": "OPERADOR", "active": true, "created_at": "..." }], "meta": { "total": 1, "seats": { "used": 1, "limit": 2, "has_room": true } } }`,
      },
      {
        method: "POST",
        path: "/api/v1/users",
        auth: "Sessão · usuarios:write",
        description: "Convida um novo usuário: cria o User com senha temporária (exibida uma única vez na resposta: não há envio de email neste ambiente). Só Owner pode convidar outro Owner. Respeita o limite de assentos do plano (campo 1, fazenda 2, grupo 5): devolve `SEAT_LIMIT_REACHED` (422) quando o limite de usuários ativos já foi atingido.",
        request: `{ "name": "João Souza", "email": "joao@fazendaboavista.com.br", "phone": "22988887777", "role": "OPERADOR" }`,
        response: `201
{ "data": { "id": "cl...", "temp_password": "Xy9k2Qmz" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/users/:id/role",
        auth: "Sessão · usuarios:write",
        description: "Altera o papel de um usuário. Não é possível alterar o próprio papel, nem promover a Owner sem ser Owner. Quem tem função no Empório: 409 `EMPORIO_ROLE` no campo `role` (\"Troque a função pela Equipe do Empório.\").",
        request: `{ "role": "ADMIN" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/users/:id/active",
        auth: "Sessão · usuarios:write",
        description: "Só para usuário do Tibé: membro da equipe do Empório (quem tem `emporio_role`) é recusado com 409 `EMPORIO_ROLE` (\"Ative ou desative pela Equipe do Empório.\"), porque ocupa o limite do Empório, não o do plano (Q190). Ativa ou desativa um usuário (nunca deleta: preserva histórico de ações). Não é possível desativar a própria conta. Desativar sempre é permitido e libera um assento; reativar consome um assento e devolve `SEAT_LIMIT_REACHED` (422) se o plano já estiver no limite. O desativado perde a sessão no request seguinte (401 na API, login no painel).",
        request: `{ "active": false }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Minha Fazenda: Propriedades e Pastos",
    note: "Módulo 29. \"Pasto\" (model Pasture) é a divisão da fazenda em áreas de pastagem; não confundir com Plot (\"Talhão\", domínio de Lavoura).",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/properties",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lista propriedades. ?include_archived=true inclui as arquivadas (excluídas por padrão).",
        response: `200
{ "data": [{ "id": "cl...", "name": "Sede", "address": "...", "city": "Montes Claros", "district": null, "area_hectares": 120.5, "archived_at": null }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/properties",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cadastra propriedade. city e area_hectares (> 0) são obrigatórios; address e district são opcionais.",
        request: `{ "name": "Sede", "city": "Montes Claros", "district": "São João da Vereda", "address": "Rodovia BR-101, km 42", "area_hectares": 120.5 }`,
        response: `201
{ "data": { "id": "cl...", "name": "Sede", "city": "Montes Claros", "district": "São João da Vereda", "area_hectares": 120.5, "archived_at": null } }`,
      },
      {
        method: "GET",
        path: "/api/v1/properties/:id",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Detalhe da propriedade.",
        response: `200
{ "data": { "id": "cl...", "name": "Sede", "address": "...", "city": "Montes Claros", "district": null, "area_hectares": 120.5 } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/properties/:id",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Edita propriedade. Todos os campos opcionais.",
        request: `{ "name": "Sede Nova", "city": "Montes Claros" }`,
        response: `200
{ "data": { "id": "cl...", "name": "Sede Nova" } }`,
      },
      {
        method: "POST",
        path: "/api/v1/properties/:id/archive",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Arquiva a propriedade (não deleta, preserva histórico de animais/talhões/pastos). Idempotente.",
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-07-10T12:00:00.000Z" } }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio",
        auth: "Sessão · emporio:read · recurso `emporio` liberado pela Plataforma",
        description: "Porta do Meu Empório (Módulo 39, F0): devolve a contagem de estabelecimentos não arquivados. 404 `NOT_FOUND` quando o recurso não está liberado para o usuário, como se a rota não existisse.",
        response: `200
{ "data": { "establishments_count": 0 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/establishments",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Lista os estabelecimentos do Empório. Esconde os arquivados; `?incluir_arquivados=1` os inclui. Quem tem vínculo (`user_ids`) vê só as lojas vinculadas; sem vínculo, vê todas. Cada loja traz `handover_confirmation_required` (a chave \"Pedir confirmação de quem recebe o dinheiro\").",
        response: `200
{ "data": [{ "id": "cl...", "name": "Central", "address": null, "city": null, "responsible_user_id": null, "allow_negative_stock": false, "handover_confirmation_required": false, "max_discount_pct": null, "default_expense_pct": 15, "default_profit_pct": 20, "archived_at": null, "user_ids": [] }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/establishments",
        auth: "Sessão · emporio:write · só OWNER e ADMIN (403 `FORBIDDEN`)",
        description: "Cria um estabelecimento. O tipo (`kind`) não existe mais: se vier no corpo, é ignorado, sem erro. Nome repetido: 409 `DUPLICATE_NAME` no campo `name`. Percentual fora de 0 a 1000: 422 no campo. `company_id` (Documento Mestre, 30/11/2026): a empresa da loja, de uma empresa ativa (senão 422 `company_id`); sem ele vale a única empresa ativa, e com mais de uma: 422 `COMPANY_REQUIRED` em `company_id` (\"Escolha a empresa.\"). A view traz `company_id`. `handover_confirmation_required` (booleano, opcional, padrão `false`): com ela desligada, a sangria e o malote entram na hora com a gerência ou na conta; ligada, ficam aguardando alguém confirmar o valor recebido. Valor que não é booleano: 422 no campo `handover_confirmation_required`.",
        request: `{ "name": "Loja Centro", "default_expense_pct": 15, "default_profit_pct": 20 }`,
        response: `201
{ "data": { "id": "cl...", "name": "Loja Centro", "user_ids": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/establishments/:id",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Um estabelecimento. Quem tem vínculo e pede outra loja recebe 404 `NOT_FOUND`. Traz `handover_confirmation_required`.",
        response: `200
{ "data": { "id": "cl...", "name": "Loja Centro", "user_ids": [] }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/establishments/:id",
        auth: "Sessão · emporio:write · OWNER, ADMIN e gestor da loja",
        description: "Edita os campos enviados (os ausentes ficam como estão; `null` limpa os opcionais). Cabeçalho do papel: `document` (CNPJ, numérico ou alfanumérico, guardado sem pontuação e em maiúscula), `phone` e `whatsapp` (até 40 caracteres), `state` (UF da lista, em maiúscula) e `zip` (CEP, 8 números guardados sem traço); recusa 422 no campo. O POST aceita os mesmos cinco. `state_registration` (Q506, Onda D): a inscrição estadual da loja, aparada, até 30 caracteres (31 ou mais: 422 no campo), vazio vira `null`; sai no cabeçalho do papel (`CNPJ ... · IE ...`, só quando preenchida) e a edição vai ao Histórico; o POST aceita também. Desde 08/11/2026 (entrega 4, Q236): `area_m2` (número, até 999999,99) e `employees_count` (inteiro), a base dos rateios por área e por funcionários; `null` limpa; recusa 422 no campo. O Financeiro (`dinheiro`) edita só esses dois: com qualquer outro campo, 403 `FORBIDDEN`. A resposta traz os dois (nulos enquanto não informados). `handover_confirmation_required` (booleano): desligada, a sangria e o malote entram na hora; ligada, aguardam a confirmação do valor. Só muda quem é Gestor daquela loja (ou acima): os demais recebem 403 `FORBIDDEN`; o Financeiro recebe mesmo mandando o valor já gravado. Valor que não é booleano: 422 no campo. A mudança vai ao Histórico em `estabelecimento.editar`.",
        request: `{ "max_discount_pct": 10, "document": "12.ABC.345/01DE-35", "state": "MG", "zip": "39400-000", "area_m2": 120, "employees_count": 4 }`,
        response: `200
{ "data": { "id": "cl...", "name": "Loja Centro", "max_discount_pct": 10, "area_m2": 120, "employees_count": 4 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/establishments/:id/archive",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Arquiva (`archived: true`) ou desarquiva (`false`). Nunca apaga.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-10-27T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/establishments/:id/users",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Substitui os vínculos usuário-loja. Lista vazia = ninguém vinculado. Usuário de outra conta ou inativo: 422 `VALIDATION_ERROR` no campo `user_ids`.",
        request: `{ "user_ids": ["cl..."] }`,
        response: `200
{ "data": { "id": "cl...", "user_ids": ["cl..."] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/establishments/:id/sellers",
        auth: "Sessão · emporio:read · qualquer papel com a loja no alcance (inclui o Caixa)",
        description: "Quem pode ser o vendedor de uma venda nesta loja: o Dono, o Gerente geral, o Administrativo e o Gestor e o Vendedor vinculados à loja. Não traz o Caixa nem usuário desativado. Loja fora do alcance ou inexistente: 404 em `establishment_id`.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Maria" }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/establishments/:id/payment-methods",
        auth: "Sessão · emporio:read · vendedor da loja (Dono, Gerente geral, Gestor, Vendedor e Caixa nas lojas dele, e Administrativo em todas)",
        description: "As formas de pagamento do balcão desta loja (Onda 5a): ligadas, não arquivadas, com maquininha ativa e que valem na loja (conta da mesma empresa, e todas as lojas ou esta na lista). Cada uma traz `kind` (`debito`, `credito` ou `outro`), `installments_enabled`, `days`, `business_day_rule`, as taxas por número de parcelas e a antecipação automática da maquininha (`auto_anticipation_enabled`, `auto_anticipation_pct_month`, `auto_anticipation_business_days`, `auto_anticipation_since` em AAAA-MM-DD), que a tela usa na prévia do líquido. Para vender por uma delas, mande o pagamento `{ \"kind\": \"forma\", \"payment_method_id\": \"cl...\", \"amount\": 300, \"installments\": 3 }` em `POST /api/v1/emporio/sales` (`installments` ausente vale 1). Loja fora do alcance ou inexistente: 404. `fees_visible` é verdadeiro para Dono, Gerente geral e Gestor da loja. Para os outros (Vendedor, Caixa e Administrativo) vem falso: `fees` traz uma linha por parcela existente, com `fee_pct` e `fee_fixed` nulos, e `days`, `business_day_rule` e os quatro campos `auto_anticipation_*` vêm nulos; `id`, `name`, `kind` e `installments_enabled` continuam.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Cielo", "kind": "credito", "installments_enabled": true, "days": 30, "business_day_rule": "proximo_dia_util", "fees": [{ "installments": 1, "fee_pct": 2.5, "fee_fixed": 0 }, { "installments": 3, "fee_pct": 4, "fee_fixed": 0 }], "auto_anticipation_enabled": false, "auto_anticipation_pct_month": null, "auto_anticipation_business_days": 1, "auto_anticipation_since": null }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/establishments/:id/authorizers",
        auth: "Sessão · emporio:read · quem vende na loja (Dono, Gerente geral, Gestor, Vendedor e Caixa nas lojas dele, e Administrativo em todas)",
        description: "Quem pode autorizar desconto acima do limite nesta loja (Q331): o Dono, o Gerente geral e o Gestor vinculado à loja, ativos e com PIN cadastrado, por ordem de nome. Só `id` e `name`: o PIN e o hash nunca saem. Loja inexistente, arquivada ou de outra conta: 404 `NOT_FOUND`; loja fora do vínculo de quem pergunta: 403.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Carlos" }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/discount-authorizations",
        auth: "Sessão · emporio:write · quem vende na loja (Dono, Gerente geral, Gestor, Vendedor e Caixa nas lojas dele, e Administrativo em todas)",
        description: "O gestor digita o PIN e o vendedor recebe a autorização de desconto (Q331 a Q333), para mandar em `discount_authorization` na venda, na troca, na edição ou no orçamento. Corpo: `establishment_id`, `authorizer_user_id` (um de `GET /api/v1/emporio/establishments/:id/authorizers`), `pin` e `discount_pct` (0 a 100, o desconto total que a autorização cobre). A resposta traz `authorization` (token assinado), `discount_pct`, `expires_at` (15 minutos) e `authorizer` (`id`, `name`). O token vale só para esta loja, para quem pediu e até o `discount_pct` informado; vale também só enquanto o autorizador continua mandando na loja, e o uso grava `discount_authorized_by_user_id` na venda. Gera `desconto.autorizar` no Histórico. Recusas: 422 `VALIDATION_ERROR` em `establishment_id`, `authorizer_user_id` (vazio, ou pessoa que não pode autorizar nesta loja), `pin` (vazio) ou `discount_pct` (fora de 0 a 100); 404 `NOT_FOUND` (loja); 422 `INVALID_PIN` em `pin` (PIN incorreto, ou autorizador sem PIN); depois de 5 PINs errados para o mesmo autorizador, 429 `PIN_LOCKED` em `pin` por 15 minutos (a trava é do autorizador, vale para qualquer vendedor, e um PIN certo zera a contagem).",
        request: `{ "establishment_id": "cl...", "authorizer_user_id": "cl...", "pin": "4821", "discount_pct": 12 }`,
        response: `201
{ "data": { "authorization": "eyJ...", "discount_pct": 12, "expires_at": "2026-11-16T15:15:00.000Z", "authorizer": { "id": "cl...", "name": "Carlos" } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/settings",
        auth: "Sessão · emporio:read · qualquer papel no Empório",
        description: "Configurações da conta: validade e rodapé do orçamento, rodapé da venda, largura da bobina e se há logo, mais as do fiado: `fiado_due_days` (prazo padrão), `fiado_block_after_days` (dias de atraso que bloqueiam o fiado), `fiado_default_limit` (limite padrão em reais, `null` = sem limite), `fiado_collection_message` (o modelo gravado, `null` = o padrão) e `fiado_collection_message_effective` (o texto que vale, com os marcadores `{nome}`, `{loja}`, `{valor}` e `{dias}`, este por extenso, como `20 dias`). `payment_approval_limit` (desde 08/11/2026): o teto de pagamento sem aprovação, em reais; `null` = sem teto. Sem nada gravado, devolve os padrões (7 dias, bobina de 80 mm, fiado de 30 dias, bloqueio após 15, sem teto) sem criar a linha. Balcão rápido (Q361): `shortcuts` (`produto` F2, `cliente` F4, `vendedor` F8, `pagamento` F9, `fechar` Ctrl+Enter), `show_shortcut_legend`, `label_default_format` (`a4` ou `rolo`), `label_a4` (3 x 7 etiquetas de 63,5 x 38,1 mm, margens 15,15 e 7,2, espaços 2,5 e 0) e `label_roll` (40 x 25 mm, 1 coluna, espaço 2), tudo em mm. Loja principal (a em que o Caixa abre para quem enxerga mais de uma): `main_establishment_id` e `main_establishment_name` (nulos sem escolha) e `main_establishment_archived` (`true` quando a loja gravada foi arquivada depois da escolha; o id continua vindo).",
        response: `200
{ "data": { "quote_validity_days": 7, "quote_footer": null, "sale_footer": null, "receipt_width": 80, "has_logo": false, "main_establishment_id": "cl...", "main_establishment_name": "Loja Centro", "main_establishment_archived": false, "logo_updated_at": null, "fiado_due_days": 30, "fiado_block_after_days": 15, "fiado_default_limit": null, "fiado_collection_message": null, "fiado_collection_message_effective": "Olá, {nome}! Aqui é da {loja}. Consta um fiado de {valor} vencido há {dias}. Pode nos ajudar a acertar? Obrigado!", "payment_approval_limit": null, "shortcuts": { "produto": "F2", "cliente": "F4", "vendedor": "F8", "pagamento": "F9", "fechar": "Ctrl+Enter" }, "show_shortcut_legend": true, "label_default_format": "a4", "label_a4": { "columns": 3, "rows": 7, "width": 63.5, "height": 38.1, "margin_top": 15.15, "margin_left": 7.2, "gap_x": 2.5, "gap_y": 0 }, "label_roll": { "width": 40, "height": 25, "columns": 1, "gap_x": 2 } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/settings/cost-scope",
        auth: "Sessão · emporio:read · só o Financeiro, o Gerente geral e o Dono (os outros papéis: 403 `FORBIDDEN`)",
        description: "A chave do custo médio (`cost_scope`: `loja` ou `empresa`) e a prévia por empresa. Entram só os produtos com saldo diferente de zero em alguma loja; o material de uso e consumo não entra na prévia. Cada produto traz `lojas` (`saldo` físico e `custo_medio` da loja), `custo_empresa` e `diferenca_max_pct` (a maior diferença entre o custo de uma loja e o da empresa, em % do custo da empresa, 2 casas; `null` sem custo). A prévia compara os dois modos e não depende da chave gravada.",
        response: `200
{ "data": { "cost_scope": "loja", "empresas": [ { "company_id": "cl...", "name": "Empresa 1", "produtos": [ { "emporio_product_id": "cl...", "name": "Ração X", "base_unit": "quilograma", "lojas": [ { "establishment_id": "cl...", "name": "MOC", "saldo": 10, "custo_medio": 10 }, { "establishment_id": "cl...", "name": "BLOCO B", "saldo": 10, "custo_medio": 20 } ], "custo_empresa": 15, "diferenca_max_pct": 33.33 } ] } ] }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/settings/cost-scope",
        auth: "Sessão · emporio:write · só o Dono (os outros papéis: 403 `FORBIDDEN`)",
        description: "Troca o custo médio entre por loja e por empresa. Vale só para o que acontecer depois: o custo congelado nas vendas passadas não muda. `cost_scope` fora da lista: 422 no campo `cost_scope`. Repetir o valor atual responde 200 sem gravar nada. Cada troca entra no Histórico (\"Ligou o custo médio por empresa\" ou \"Voltou ao custo médio por loja\").",
        request: `{ "cost_scope": "empresa" }`,
        response: `200
{ "data": { "cost_scope": "empresa" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/settings/balcao",
        auth: "Sessão · emporio:write · só o Gerente geral e o Dono (os outros papéis: 403 `FORBIDDEN`)",
        description: "Balcão rápido (Q361). Teclas dos atalhos (`shortcut_product`, `shortcut_customer`, `shortcut_seller`, `shortcut_payment`, `shortcut_close`), da lista `F2`, `F4`, `F8`, `F9`, `Ctrl+Enter`, `Alt+1` a `Alt+9`; tecla repetida entre ações: 422 no campo da segunda. `show_shortcut_legend`; `label_default_format` (`a4` ou `rolo`); medidas em mm da folha A4 (`label_a4_columns`, `label_a4_rows`, `label_a4_width`, `label_a4_height`, `label_a4_margin_top`, `label_a4_margin_left`, `label_a4_gap_x`, `label_a4_gap_y`) e do rolo (`label_roll_width`, `label_roll_height`, `label_roll_columns` de 1 a 3, `label_roll_gap_x`). Todos opcionais, recusa 422 no próprio campo: medida zero ou negativa, e grade da folha que não cabe em 210 x 297 mm (em `label_a4_width` ou `label_a4_height`). Devolve as configurações inteiras, como o GET. Entra no Histórico como `configuracoes.balcao`, com o antes e o depois.",
        request: `{ "shortcut_product": "Alt+1", "label_roll_width": 50 }`,
        response: `200
{ "data": { "shortcuts": { "produto": "Alt+1", "cliente": "F4", "vendedor": "F8", "pagamento": "F9", "fechar": "Ctrl+Enter" }, "show_shortcut_legend": true, "label_default_format": "a4", "label_a4": { "columns": 3, "rows": 7, "width": 63.5, "height": 38.1, "margin_top": 15.15, "margin_left": 7.2, "gap_x": 2.5, "gap_y": 0 }, "label_roll": { "width": 50, "height": 25, "columns": 1, "gap_x": 2 }, "quote_validity_days": 7, "receipt_width": 80 }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/settings/approval",
        auth: "Sessão · emporio:write · só o Gerente geral e o Dono (o Financeiro e os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Define o teto de pagamento sem aprovação (Q227). `payment_approval_limit`: de 0.01 a 99999999.99, ou `null` para não ter teto (422 em `payment_approval_limit`). Pagar contas acima do teto, para quem não é da conta (Financeiro e Gestor da loja), vira um pedido de aprovação em vez de pagamento. O teto compara o maior entre o principal (mais os cheques) e o dinheiro que sai, com juros e multa; o desconto não baixa o valor comparado. Devolve as configurações inteiras, como o GET. Entra no Histórico como `configuracoes.editar`, com o campo, o antes e o depois.",
        request: `{ "payment_approval_limit": 2000 }`,
        response: `200
{ "data": { "quote_validity_days": 7, "quote_footer": null, "sale_footer": null, "receipt_width": 80, "has_logo": false, "logo_updated_at": null, "fiado_due_days": 30, "fiado_block_after_days": 15, "fiado_default_limit": null, "fiado_collection_message": null, "fiado_collection_message_effective": "Olá, {nome}! Aqui é da {loja}. Consta um fiado de {valor} vencido há {dias}. Pode nos ajudar a acertar? Obrigado!", "payment_approval_limit": 2000 }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/settings/fiado",
        auth: "Sessão · emporio:write · só o Financeiro, o Gerente geral e o Dono (os outros papéis: 403 `FORBIDDEN`)",
        description: "Grava as regras do fiado da conta. Chave ausente mantém. `fiado_due_days`: prazo padrão, 1 a 365. `fiado_block_after_days`: dias de atraso que bloqueiam o fiado do cliente, 1 a 365. `fiado_default_limit`: de 0 a 99999999.99, `null` tira o limite (zero é \"ninguém compra fiado\" sem um limite próprio). `fiado_collection_message`: até 500 caracteres, vazio volta ao texto padrão. Recusa 422 no campo. Devolve as configurações inteiras, como o GET. Entra no Histórico como `configuracoes.editar`, com o campo, o antes e o depois.",
        request: `{ "fiado_due_days": 45, "fiado_block_after_days": 20, "fiado_default_limit": 2000 }`,
        response: `200
{ "data": { "quote_validity_days": 7, "quote_footer": null, "sale_footer": null, "receipt_width": 80, "has_logo": false, "logo_updated_at": null, "fiado_due_days": 45, "fiado_block_after_days": 20, "fiado_default_limit": 2000, "fiado_collection_message": null, "fiado_collection_message_effective": "Olá, {nome}! Aqui é da {loja}. Consta um fiado de {valor} vencido há {dias}. Pode nos ajudar a acertar? Obrigado!" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/settings",
        auth: "Sessão · emporio:write · só o dono e o gerente geral (403 `FORBIDDEN`)",
        description: "Grava os campos enviados. `quote_validity_days`: inteiro de 1 a 365. Rodapés: até 500 caracteres, vazio vira `null`. `receipt_width`: 80 ou 58. Recusa 422 no campo. Entra no Histórico como `configuracoes.editar`. `main_establishment_id` (texto ou `null`): a loja principal; pode ir sozinho, sem mexer nos outros campos, e `null` limpa. Loja inexistente, de outra conta ou arquivada (mesmo a que já está gravada): 422 `VALIDATION_ERROR` em `main_establishment_id` (\"Escolha uma loja ativa.\").",
        request: `{ "quote_validity_days": 10, "quote_footer": "Pague no Pix", "receipt_width": 58 }`,
        response: `200
{ "data": { "quote_validity_days": 10, "quote_footer": "Pague no Pix", "sale_footer": null, "receipt_width": 58, "has_logo": false, "main_establishment_id": "cl...", "main_establishment_name": "Loja Centro", "main_establishment_archived": false, "logo_updated_at": null, "fiado_due_days": 30, "fiado_block_after_days": 15, "fiado_default_limit": null, "fiado_collection_message": null, "fiado_collection_message_effective": "Olá, {nome}! Aqui é da {loja}. Consta um fiado de {valor} vencido há {dias}. Pode nos ajudar a acertar? Obrigado!" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/settings/logo",
        auth: "Sessão · emporio:read · qualquer papel no Empório",
        description: "Devolve a imagem do logo (PNG ou JPEG) com o `Content-Type` gravado e `Cache-Control: private, max-age=300`. Sem logo: 404 `NOT_FOUND`.",
        response: `200
(bytes da imagem)`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/settings/logo",
        auth: "Sessão · emporio:write · só o dono e o gerente geral",
        description: "Troca o logo. O tipo é conferido pelos bytes (PNG ou JPEG), não pelo `mime` informado, e o limite é 200 KB depois de decodificado. Recusa 422 no campo `logo`. Entra no Histórico como `configuracoes.logo`.",
        request: `{ "data_base64": "iVBORw0KGgo...", "mime": "image/png" }`,
        response: `200
{ "data": { "has_logo": true, "logo_updated_at": "2026-11-04T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/settings/logo",
        auth: "Sessão · emporio:write · só o dono e o gerente geral",
        description: "Remove o logo. Sem logo gravado, responde 200 sem mudar nada.",
        response: `200
{ "data": { "has_logo": false, "logo_updated_at": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/segments",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado · menos o Caixa",
        description: "Os segmentos de produto da conta, por nome. O segmento agrupa produtos para filtrar a lista e o estoque, e não esconde produto de ninguém. Esconde os arquivados; `?incluir_arquivados=1` os inclui, com `archived: true`. `product_count` conta os produtos do segmento, sem os arquivados e sem as máquinas. Caixa: 403 `FORBIDDEN`.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Grãos", "archived": false, "product_count": 12 }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/segments",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Gestor da loja",
        description: "Cria um segmento. `name` é guardado sem espaço nas pontas e com um espaço só entre palavras, até 40 caracteres. Recusas, todas no campo `name`: vazio, 422 \"Informe o nome do segmento.\"; mais de 40 caracteres, 422 \"O nome do segmento tem até 40 caracteres.\"; nome de outro segmento ativo, sem diferenciar maiúsculas, acento nem espaços, 409 `DUPLICATE_NAME` \"Já existe um segmento com esse nome.\"; nome de um arquivado, 409 `DUPLICATE_NAME` \"Já existe um segmento arquivado com esse nome. Reative em vez de criar outro.\". Quem não é Dono, Gerente geral nem Gestor: 403 `FORBIDDEN`. Entra no Histórico como `segmento.criar`.",
        request: `{ "name": "Grãos" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Grãos", "archived": false, "product_count": 0 }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/segments/:id",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Gestor da loja",
        description: "Renomeia (`name`), arquiva (`archived: true`) ou reativa (`archived: false`) o segmento. Arquivado, ele sai das escolhas e continua nos produtos que já o têm. Não há rota para apagar. Recusas: sem `name` nem `archived`, 422 no campo `name` \"Informe o que mudar.\"; `name` segue as recusas do POST (422 e 409 no campo `name`); `archived` que não é `true` nem `false`, 422 no campo `archived`; segmento inexistente ou de outra conta, 404 \"Segmento não encontrado.\"; quem não é Dono, Gerente geral nem Gestor, 403 `FORBIDDEN`. Pedido igual ao que já está responde 200 sem mudar nada. Entra no Histórico como `segmento.editar`, `segmento.arquivar` ou `segmento.reativar`.",
        request: `{ "name": "Peças", "archived": false }`,
        response: `200
{ "data": { "id": "cl...", "name": "Peças", "archived": false, "product_count": 3 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/product-categories",
        auth: "Sessão · emporio:read · quem tem a chave `cadastrar_produto` ou dá entrada em notas e compras",
        description: "As categorias de produto da conta, por nome: as mesmas do Estoque da fazenda e da Lista de compra. Esconde as arquivadas; `?incluir_arquivadas=1` as inclui. `products_count` não conta produto arquivado. `system` marca a categoria em que a Gestão de Máquinas grava. Sem a permissão: 403 `FORBIDDEN`.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Sal mineral", "archived": false, "products_count": 4, "system": false }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/product-categories",
        auth: "Sessão · emporio:write · quem tem a chave `cadastrar_produto` ou dá entrada em notas e compras",
        description: "Cria uma categoria (`name`, até 60 caracteres, guardado sem espaço nas pontas). Recusas no campo `name`: 422 `VALIDATION_ERROR` \"Informe o nome da categoria.\" ou \"O nome vai até 60 caracteres.\"; 409 `CATEGORIA_REPETIDA`, sem diferenciar maiúsculas: \"Já existe uma categoria com esse nome.\", \"Já existe uma categoria arquivada com esse nome. Reative a que existe.\" ou \"Esse era o nome de origem da categoria {nome atual}. Escolha outro nome.\". Vai ao Histórico como `categoria.criar`.",
        request: `{ "name": "Sementes tratadas" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Sementes tratadas", "archived": false, "products_count": 0, "system": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/product-categories/:id",
        auth: "Sessão · emporio:write · quem tem a chave `cadastrar_produto` ou dá entrada em notas e compras",
        description: "Renomeia (`name`), arquiva (`archived: true`) ou reativa (`archived: false`). Não há rota para apagar. Arquivada, ela sai das escolhas e continua nos produtos que já a têm. O nome de origem (o de antes da primeira renomeação) não volta a nascer. Com os dois campos, qualquer recusa impede as duas mudanças; mandar o que já está gravado responde 200 sem gravar. Recusas: sem `name` nem `archived`, 422 em `name` \"Informe o que mudar.\"; `name` segue as recusas do POST; `archived` que não é booleano, 422 em `archived` \"Informe se é para arquivar ou reativar.\"; arquivar a categoria de máquinas, 409 `CATEGORIA_DE_SISTEMA` em `archived` (\"A Gestão de Máquinas grava nesta categoria: ela pode ser renomeada, mas não arquivada.\"); inexistente ou de outra conta, 404 `NOT_FOUND`. Histórico: `categoria.editar`, `categoria.arquivar` e `categoria.reativar`.",
        request: `{ "name": "Sal e minerais" }`,
        response: `200
{ "data": { "id": "cl...", "name": "Sal e minerais", "archived": false, "products_count": 4, "system": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/products",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Lista os produtos do Empório (configuração comercial sobre o `Product`). Esconde os arquivados; `?incluir_arquivados=1` os inclui. `track_sealed` nulo é automático e `track_sealed_efetivo` traz o valor resolvido. `?q=` procura sem acento no nome, na marca, no fabricante e no código interno; `?species=` filtra por uma espécie (`cao`, `gato`, `bovino`, `equino`, `ovino_caprino`, `suino`, `aves`, `peixes`, `outros`; outra: 422 no campo `species`). `?establishment_id=` devolve só os produtos que valem nessa loja (Q640); loja fora do alcance de quem pede: 404 no campo `establishment_id`. Cada produto traz `all_stores` (booleano) e `stores` (`{ id, name }` das lojas ativas em que vale; vazio quando `all_stores` é verdadeiro; com `all_stores` falso, vazio quer dizer que as lojas marcadas estão arquivadas). `?segment_id=` filtra por um segmento (id, mesmo arquivado) ou, com `none`, traz só os produtos sem segmento nenhum; id que não existe devolve lista vazia. Cada produto traz `segments` (`{ id, name, archived }`, por nome, arquivados inclusive; vazio quando não há segmento). `?kind=` filtra pelo tipo do produto (`venda`, `materia_prima` ou `uso_consumo`; outro valor: 422 no campo `kind`). Cada produto traz `kind`, que é o campo do tipo; `is_supply` continua na resposta, derivado dele (verdadeiro quando `kind` não é `venda`).",
        response: `200
{ "data": [{ "id": "cl...", "product_id": "cl...", "name": "Sal grosso", "category_id": "cl...", "category_name": "Outros", "brand": null, "base_unit": "quilograma", "content_qty": null, "content_unit": null, "manufacturer": null, "internal_code": null, "species": [], "kind": "venda", "is_supply": false, "created_in_emporio": true, "reference_cost": 10, "track_sealed": null, "track_sealed_efetivo": false, "track_lot": false, "track_expiry": false, "expense_pct": null, "profit_pct": null, "archived_at": null, "all_stores": true, "stores": [], "segments": [{ "id": "cl...", "name": "Grãos", "archived": false }] }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/products",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · e Fiscal e Administrativo",
        description: "Põe um produto no Empório. Com `product_id`, usa um produto que já existe na conta; com `name` e `category_id`, cria o produto (e o marca como criado no Empório). `base_unit` (`quilograma`, `litro`, `metro`, `unidade`, `saca` ou `fardo`) é obrigatória nos dois casos. Conteúdo (`content_qty` e `content_unit`): obrigatório em `saca` (em `quilograma` ou `litro`) e em `fardo` (em `quilograma`, `litro` ou `unidade`), opcional em `unidade` (`quilograma` ou `litro`), proibido em `quilograma`, `litro` e `metro`; maior que zero, inteiro quando a unidade do conteúdo é `unidade`; recusa é 422 no campo `content_qty` ou `content_unit`. O conteúdo é fixo depois de criado. Saca e fardo nascem com a apresentação fechada que vale 1 (\"Saca 10 kg\", \"Fardo 12 un\"). Dados opcionais: `brand` e `manufacturer` (até 80), `internal_code` (até 30, único na conta: 409 `DUPLICATE_CODE` no campo `internal_code`) e `species` (lista de ids; fora da lista: 422 no campo `species`). Produto já no Empório: 409 `ALREADY_IN_EMPORIO`. Nome repetido: 409 `DUPLICATE_NAME` no campo `name`. `kind` (opcional, padrão `venda`) é o tipo do produto: `venda`, `materia_prima` (não se vende) ou `uso_consumo` (material que a loja gasta: não se vende, só tem quantidade no estoque, e a saca ou o fardo nascem com a embalagem só para compra e não fechada); outro valor: 422 no campo `kind`. `is_supply` (`true` ou `false`) continua aceito e só vale sem `kind` (`true` é `materia_prima`, `false` é `venda`); outro valor: 422 no campo `is_supply`. Na resposta ele é derivado de `kind`. `store_ids` (opcional; ausente ou `null`: todas as lojas) diz em quais lojas o produto vale (Q643): lista de lojas ativas, com pelo menos uma; loja arquivada, inexistente ou de outra conta: 404 no campo `store_ids`; lista vazia: 422 no campo `store_ids`. Produto nasce sem saldo, então não há recusa por estoque. Quem não pode mudar as lojas de um produto (Q647) recebe 403 no campo `store_ids` ao mandar a lista; sem a lista, o cadastro segue normal. `segment_ids` (opcional; ausente: sem segmento) marca os segmentos do produto, todos ativos; id inexistente ou de segmento arquivado: 404 no campo `segment_ids` \"Segmento não encontrado.\". A resposta traz `segments`.",
        request: `{ "name": "Ração 10 kg", "category_id": "cl...", "base_unit": "saca", "kind": "venda", "content_qty": 10, "content_unit": "quilograma", "reference_cost": 80, "brand": "Marca", "internal_code": "RC-10", "species": ["cao"], "segment_ids": ["cl..."] }`,
        response: `201
{ "data": { "id": "cl...", "name": "Ração 10 kg", "base_unit": "saca", "content_qty": 10, "content_unit": "quilograma", "species": ["cao"], "kind": "venda", "is_supply": false, "all_stores": true, "stores": [], "segments": [{ "id": "cl...", "name": "Grãos", "archived": false }], "presentations": [{ "id": "cl...", "name": "Saca 10 kg", "base_qty": 1, "content_equivalent": 10, "is_sealed_package": true, "purchase_only": false, "archived_at": null }], "prices": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/products/candidates",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Produtos da conta ainda fora do Empório (não arquivados), para o \"usar no Empório\".",
        response: `200
{ "data": [{ "id": "cl...", "name": "Sal mineral", "category_id": "cl...", "category_name": "Nutrição", "brand": null, "unit": "saca" }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/products/:id",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "O produto (`:id` é o do produto do Empório) com as apresentações e a tabela de preço: uma linha por loja visível ao usuário em que o produto vale (Q640) e apresentação ativa, mesmo sem preço cadastrado, com custo (`reference_cost × base_qty`), percentuais efetivos e preço sugerido (`custo × (1 + despesas/100) × (1 + lucro/100)`, nulo sem custo). Cada linha traz, POR APRESENTAÇÃO e para a loja da linha, `average_cost` (custo médio; nulo com saldo zero ou negativo) e `suggested_cost`, o custo único do produto (Q297, Q299): o médio com estoque; sem estoque, a última compra; sem compra, o custo de referência. `suggested_cost_source` diz qual (`medio`, `ultima_compra` ou `referencia`). O preço sugerido usa esse custo; o custo da venda e o Resultado seguem pelo custo médio. Traz `kind` (`venda`, `materia_prima` ou `uso_consumo`), `is_supply` (derivado de `kind`: verdadeiro quando não é `venda`) e, em cada apresentação, `purchase_only` (só para compra, não se vende) (Q486). Traz `all_stores` e `stores` (as lojas ativas em que vale; vazio quando `all_stores` é verdadeiro), e `prices` só tem as lojas em que o produto vale. Traz `segments` (`{ id, name, archived }`, por nome, arquivados inclusive).",
        response: `200
{ "data": { "id": "cl...", "name": "Sal grosso", "kind": "venda", "is_supply": false, "all_stores": true, "stores": [], "segments": [{ "id": "cl...", "name": "Grãos", "archived": false }], "presentations": [{ "id": "cl...", "name": "Saca 10 kg", "base_qty": 10, "content_equivalent": null, "is_sealed_package": true, "purchase_only": false, "archived_at": null }], "prices": [{ "establishment_id": "cl...", "establishment_name": "Loja Centro", "presentation_id": "cl...", "price": null, "cost": 100, "expense_pct": null, "profit_pct": null, "expense_pct_efetivo": 15, "profit_pct_efetivo": 20, "suggested_price": 138, "average_cost": 100, "suggested_cost": 100, "suggested_cost_source": "medio" }] }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/products/:id",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR (`expense_pct` e `profit_pct` só OWNER e ADMIN) · e Fiscal e Administrativo",
        description: "Edita o nome (`name`: em branco é 422 no campo, repetido em outro produto, sem diferenciar maiúsculas, é 409 `DUPLICATE_NAME`; as vendas antigas passam a mostrar o nome novo), custo de referência, `brand`, `manufacturer`, `internal_code` (repetido: 409 `DUPLICATE_CODE`), `species`, lacrado/avulso (`track_sealed`: `true`, `false` ou `null` para voltar ao automático), lote, validade e a exceção de percentuais do produto. Mandar `content_qty` ou `content_unit` é 422 no campo: o conteúdo não muda depois de criado. `kind` (`venda`, `materia_prima` ou `uso_consumo`) troca o tipo; outro valor: 422 no campo `kind`. `is_supply` continua aceito e só vale sem `kind` (`true` é `materia_prima`, `false` é `venda`; repetir o valor que o produto já tem não muda o tipo); outro valor: 422 no campo `is_supply`. Entre `venda` e `materia_prima` a troca é livre. Virar `uso_consumo`, ou deixar de ser, pode dar 409 `TIPO_NAO_MUDA` no campo `kind`: material que já tem estoque ou nota não muda de tipo; produto que já teve venda, orçamento, compra, nota, transferência, composição própria ou movimento de estoque não vira uso e consumo (estoque inicial e contagem só não impedem quando o produto não separa embalagem fechada de avulso); e preço de venda, uso como componente de composição ou regra de venda ativa precisam ser tirados antes. Ao virar `uso_consumo`, as embalagens passam a ser só para compra e não fechadas. A mudança entra no Histórico como \"Tipo\". Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). `segment_ids` é a lista inteira dos segmentos ativos do produto (`[]` tira todos os ativos; ausente não mexe). A ligação com segmento arquivado fica como está: o id de um arquivado que o produto já tem é aceito, e o de um que ele não tem, ou que não existe, é 404 no campo `segment_ids` \"Segmento não encontrado.\". A mudança entra no Histórico como \"Segmentos\".",
        request: `{ "reference_cost": 12.5, "track_sealed": null, "expense_pct": 10, "segment_ids": ["cl..."] }`,
        response: `200
{ "data": { "id": "cl...", "reference_cost": 12.5, "track_sealed": null, "expense_pct": 10, "segments": [{ "id": "cl...", "name": "Grãos", "archived": false }] }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/products/stores",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · e Fiscal e Administrativo · só quem enxerga todas as lojas ativas (os outros: 403)",
        description: "Define em quais lojas um ou vários produtos valem (Q647). `product_ids` vai de 1 a 500 produtos. `store_ids` é obrigatório: a lista de lojas ativas, ou `null` para todas as lojas (sem o campo: 422). Produto sem lista vale em todas; produto com lista vale só nelas. Produto que já está com a lista pedida não entra em `changed` nem em `refused`. Tirar uma loja em que o produto tem saldo diferente de zero é recusado para esse produto (Q642): ele fica como estava e sai em `refused`, uma linha por loja, com a quantidade. Isso não é erro da chamada. Erros: lista de lojas vazia: 422 em `store_ids`; loja arquivada, inexistente ou de outra conta: 404 em `store_ids`; lista de produtos vazia ou com mais de 500: 422 em `product_ids`; produto inexistente ou de outra conta: 404 em `product_ids`; produto que é máquina usada: 422 `USE_MACHINE_PAGE` em `product_ids` (mexa nele pela ficha). Quem não edita produto ou não enxerga todas as lojas ativas: 403, sem campo. Cada mudança entra no Histórico com a lista de antes e a de depois.",
        request: `{ "product_ids": ["cl...", "cl..."], "store_ids": ["cl...", "cl..."] }`,
        response: `200
{ "data": { "changed": ["cl..."], "refused": [{ "emporio_product_id": "cl...", "product_name": "Ração Pet", "establishment_id": "cl...", "establishment_name": "Loja Centro", "balance": 12, "base_unit": "quilograma" }] }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/products/segments",
        auth: "Sessão · emporio:write · quem edita produto (Dono, Gerente geral, Gestor e o Vendedor com a chave Cadastrar e editar produto) · e Fiscal e Administrativo",
        description: "Acrescenta e tira segmentos de um ou vários produtos de uma vez. `product_ids` vai de 1 a 500 produtos (repetido conta uma vez). `add_segment_ids` e `remove_segment_ids` vão sempre no corpo, e pelo menos uma das duas tem item. Segmento arquivado não se acrescenta, mas pode ser tirado. `changed` traz só os produtos cujo conjunto de segmentos mudou: quem já estava como pedido fica de fora. Recusas, sem gravar nada: `product_ids` vazio, 422 \"Escolha pelo menos um produto.\"; mais de 500, 422 \"Escolha até 500 produtos por vez.\"; as duas listas de segmento vazias, 422 em `add_segment_ids` \"Marque o que acrescentar ou o que tirar.\"; o mesmo segmento nas duas, 422 em `add_segment_ids` \"O mesmo segmento não pode ser acrescentado e tirado.\"; segmento a acrescentar inexistente ou arquivado, 404 em `add_segment_ids`; segmento a tirar inexistente, 404 em `remove_segment_ids`; produto inexistente ou de outra conta, 404 em `product_ids`; produto que é máquina usada, 422 `USE_MACHINE_PAGE` em `product_ids`; quem não edita produto, 403 `FORBIDDEN`, sem campo. Cada produto mudado ganha uma linha `produto.segmentos` no Histórico.",
        request: `{ "product_ids": ["cl...", "cl..."], "add_segment_ids": ["cl..."], "remove_segment_ids": [] }`,
        response: `200
{ "data": { "changed": ["cl..."] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/products/:id/archive",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · o Administrativo só com a chave Cadastrar e editar produto",
        description: "Arquiva (`archived: true`) ou desarquiva (`false`) o produto do Empório. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha).",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-10-27T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/products/:id/convert-unit",
        auth: "Sessão · emporio:read · OWNER, ADMIN e OPERADOR (a mesma permissão de cadastrar produto) · o Administrativo só com a chave Cadastrar e editar produto",
        description: "A prévia de \"Converter para quilo\" (Q320, Q321) de um produto que conta o estoque em saca ou fardo, com o conteúdo informado (`content_qty` e `content_unit`). Mostra, por loja com movimento, o saldo e o custo médio antes e depois (`balance_before`/`balance_after`, `average_cost_before`/`average_cost_after`), o `reference_cost` antes e depois e cada apresentação (`base_qty_before`/`base_qty_after`). `check: true` marca a apresentação avulsa cujo valor novo não é múltiplo de 50 g (50 ml; inteiro em unidade). Produto que não é saca nem fardo, ou sem conteúdo: 422. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha).",
        response: `200
{ "data": { "product_id": "cl...", "name": "Milho 15 kg", "from_unit": "saca", "to_unit": "quilograma", "content_qty": 15, "stores": [{ "establishment_id": "cl...", "name": "Loja Centro", "balance_before": 12, "balance_after": 180, "average_cost_before": 90, "average_cost_after": 6 }], "reference_cost_before": 90, "reference_cost_after": 6, "presentations": [{ "id": "cl...", "name": "Saca 15 kg", "sealed": true, "archived": false, "base_qty_before": 1, "base_qty_after": 15, "check": false }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/products/:id/convert-unit",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · o Administrativo só com a chave Cadastrar e editar produto",
        description: "Converte o produto para a unidade do conteúdo (Q320), numa transação só e para todas as lojas: multiplica pelo conteúdo as quantidades na unidade-base (apresentações, movimentações, itens de compra, venda, devolução e transferência, limites, composição, produção) e divide os custos por unidade-base. O saldo continua sendo a soma das movimentações. `content_qty` é o conteúdo que a prévia mostrou; se mudou, 422 no campo `content_qty` e nada é gravado. Produto já convertido: 422 em `base_unit`. Devolve `content_qty`, `from_unit`, `to_unit` e o produto no formato de `GET /api/v1/emporio/products/:id`. Desde 13/11/2026. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha).",
        request: `{ "content_qty": 15 }`,
        response: `200
{ "data": { "content_qty": 15, "from_unit": "saca", "to_unit": "quilograma", "product": { "id": "cl...", "base_unit": "quilograma", "content_qty": null, "presentations": [] } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/products/:id/presentations",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · e Fiscal e Administrativo",
        description: "Cria uma apresentação (forma de venda). `base_qty` é quanto ela vale na unidade-base: maior que zero, e inteira quando a unidade-base é `unidade`. Em produto com conteúdo, pode-se mandar `content_qty` (quanto cabe, na unidade do conteúdo) no lugar de `base_qty`: `base_qty = content_qty / conteúdo`. Os dois juntos, ou `content_qty` em produto sem conteúdo, é 422 no campo `content_qty`; também é 422 quando a divisão não fecha em 3 casas (\"1 kg não divide a saca de 30 kg em partes exatas\"). `content_equivalent` é `base_qty` vezes o conteúdo, nulo sem conteúdo. Nome repetido no produto: 409 `DUPLICATE_NAME`. `purchase_only` (opcional, padrão `false`): embalagem só para compra, que não se vende (Q486); valor que não é `true` ou `false`: 422 no campo `purchase_only`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). Em produto de uso e consumo a embalagem é sempre só para compra: mandar `purchase_only: false` ou `is_sealed_package` verdadeiro é 422 `PRODUTO_DE_USO_E_CONSUMO` no campo enviado.",
        request: `{ "name": "Meio saco", "content_qty": 5, "is_sealed_package": false, "barcode": null }`,
        response: `201
{ "data": { "id": "cl...", "name": "Meio saco", "base_qty": 0.5, "content_equivalent": 5, "is_sealed_package": false, "barcode": null, "purchase_only": false, "archived_at": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/presentations/:id",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · e Fiscal e Administrativo",
        description: "Edita nome, `base_qty` (ou `content_qty`, com as mesmas regras da criação), `is_sealed_package` e `barcode` da apresentação. `barcode`: só dígitos, 8, 12 ou 13, com o dígito verificador conferido (422 em `barcode`: \"O código de barras tem 8 ou 13 números.\" ou \"O código de barras não confere: verifique os números.\"); vazio ou `null` tira o código; o de 12 (UPC-A) é gravado com \"0\" na frente. Código já em outra apresentação ativa (apresentação e produto sem arquivar): 409 `BARCODE_IN_USE` em `barcode`, nomeando produto e apresentação. Entra no Histórico com o antes e o depois. `purchase_only` (`true` ou `false`) liga e desliga a marca de só para compra (Q486); outro valor: 422 no campo `purchase_only`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). Em produto de uso e consumo a embalagem é sempre só para compra: mandar `purchase_only: false` ou `is_sealed_package` verdadeiro é 422 `PRODUTO_DE_USO_E_CONSUMO` no campo enviado.",
        request: `{ "base_qty": 25, "barcode": "4006381333931" }`,
        response: `200
{ "data": { "id": "cl...", "name": "Saca 10 kg", "base_qty": 25, "content_equivalent": null, "is_sealed_package": true, "barcode": "4006381333931", "purchase_only": false, "archived_at": null }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/presentations/barcode",
        auth: "Sessão · emporio:write · quem tem a chave `cadastrar_produto` (os outros: 403 `FORBIDDEN`) · e Fiscal e Administrativo",
        description: "Devolve o próximo código de barras interno, sem gravar em apresentação: EAN-13 que começa com \"20\", 10 dígitos de sequência da conta e o dígito verificador. Pula o código que já estiver em apresentação ativa. O painel só preenche o campo; quem grava é o salvar da apresentação.",
        response: `200
{ "data": { "barcode": "2000000000017" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/presentations/:id/archive",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · o Administrativo só com a chave Cadastrar e editar produto",
        description: "Arquiva (`archived: true`) ou desarquiva (`false`) a apresentação. Desarquivar com o código de barras já em outra apresentação ativa: 409 `BARCODE_IN_USE`, e nada muda. O mesmo vale ao desarquivar o produto (`POST /api/v1/emporio/products/:id/archive`). Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha).",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-10-27T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/prices",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Upsert do preço de uma apresentação numa loja, com a exceção de percentuais dela. Campo `null` ou ausente limpa. Loja fora do vínculo do usuário: 404. Preço negativo ou percentual fora de 0 a 1000: 422 no campo. Material de uso e consumo não tem preço de venda: 422 `PRODUTO_DE_USO_E_CONSUMO` no campo `price`.",
        request: `{ "establishment_id": "cl...", "presentation_id": "cl...", "price": 138, "expense_pct": null, "profit_pct": null }`,
        response: `200
{ "data": { "establishment_id": "cl...", "presentation_id": "cl...", "price": 138, "expense_pct": null, "profit_pct": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/stock",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Saldo da loja por produto (`?establishment_id=` obrigatório; sem ele, 422 no campo). Cada linha: total, avulso, lacrado por apresentação em embalagens, custo médio ponderado móvel, `estimated` quando alguma entrada não teve custo, limites, `needs_restock` e `suggested_qty`. Por unidade-base: `stock_balance` (o mesmo `total_qty`), `average_cost` (nulo com saldo zero ou negativo) e `suggested_cost`, o custo único do produto na loja (Q297, Q299), com `suggested_cost_source` (`medio`, `ultima_compra` ou `referencia`). Saldo é sempre a soma das movimentações. Desde 13/11/2026, `sealed` traz uma linha por TAMANHO de embalagem fechada (Q323): `presentation_id` é o da fechada ativa mais antiga do tamanho, `name` junta os nomes com ' / ' (\"Saca 40 kg / ATACADO\") e `presentation_ids` lista todas. Loja fora do vínculo do usuário: 404. Loja que não é das lojas do produto (Q640) só aparece com saldo diferente de zero, com `outside_product_stores: true` (Q641); sem saldo, o par não vem. Esse par nunca pede reposição, e a soma do consolidado não muda. `?segment_id=` filtra por um segmento (id) ou, com `none`, traz só os produtos sem segmento; id que não existe devolve lista vazia. `stock_value` é o valor a custo da linha, em reais (saldo vezes `average_cost`; zero com saldo zero). Ele é nulo, e a linha fica fora de qualquer total, com saldo negativo (`negative_stores: 1`) ou com saldo e sem custo (`no_cost_stores: 1`). Cada linha traz `kind`, o tipo do produto. O material de uso e consumo (`uso_consumo`) fica fora desta rota, e ela não tem filtro de tipo.",
        response: `200
{ "data": [{ "establishment_id": "cl...", "emporio_product_id": "cl...", "product_name": "Ração Pet", "kind": "venda", "base_unit": "quilograma", "total_qty": 25, "loose_qty": 5, "sealed": [{ "presentation_id": "cl...", "name": "Saca 10 kg", "packages": 2, "base_qty": 10 }], "average_cost": 19.36, "suggested_cost": 19.36, "suggested_cost_source": "medio", "estimated": false, "min_qty": 10, "max_qty": 50, "needs_restock": false, "suggested_qty": 25, "outside_product_stores": false, "stock_value": 484, "no_cost_stores": 0, "negative_stores": 0 }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/stock/consolidated",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Um saldo por produto somando as lojas visíveis ao usuário, com o custo médio ponderado pelo saldo de cada loja. Loja que não é das lojas do produto (Q640) entra só se tiver saldo diferente de zero (Q641; o consolidado não marca o par); sem saldo, não entra. `?segment_id=` filtra como em `GET /api/v1/emporio/stock`. `stock_value` é a soma, em reais, das lojas que têm valor, e não `total_qty` vezes `average_cost`: loja com saldo negativo ou com saldo e sem custo fica fora da soma (não abate as outras) e é contada em `negative_stores` ou `no_cost_stores`. É nulo quando nenhuma loja com saldo tem valor. Cada linha traz `kind`. O material de uso e consumo fica fora desta rota, e ela não tem filtro de tipo.",
        response: `200
{ "data": [{ "emporio_product_id": "cl...", "product_name": "Ração Pet", "kind": "venda", "total_qty": 40, "average_cost": 19.1, "stock_value": 764, "no_cost_stores": 0, "negative_stores": 0 }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/products/:id/material-purchases",
        auth: "Sessão · emporio:read · quem pode lançar conta a pagar (Vendedor e Caixa: 403 `FORBIDDEN`)",
        description: "As compras de um material de uso e consumo: os itens de notas lançadas ligados a ele, dos últimos 12 meses, das lojas visíveis ao usuário, da mais recente (até 50 linhas). `total_12m` soma, em reais, todas as compras do período. `date` (AAAA-MM-DD) é o dia da entrada no estoque ou, sem entrada, o da emissão; `quantity` é na unidade-base (`unit`). Produto inexistente ou que não é de uso e consumo: 404.",
        response: `200
{ "data": { "total_12m": 180, "lines": [{ "invoice_id": "cl...", "date": "2026-12-14", "supplier_name": "Distribuidora Boa Safra", "quantity": 500, "unit": "unidade", "amount": 180 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/products/:id/stock",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Saldo de um produto do Empório em cada loja visível ao usuário, mais o consolidado. Loja que não é das lojas do produto (Q640) aparece só com saldo diferente de zero, com `outside_product_stores: true`, e não pede reposição (Q641). Vale para produto de qualquer tipo. Cada linha de `stores` traz `kind`; no material de uso e consumo só há quantidade: custo e valor vêm nulos.",
        response: `200
{ "data": { "emporio_product_id": "cl...", "product_name": "Ração Pet", "base_unit": "quilograma", "stores": [], "consolidated": { "total_qty": 40 } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/stock/implantation",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · o Administrativo só com a chave Informar estoque inicial",
        description: "Estoque inicial, uma vez por produto e loja (segunda vez: 409 `ALREADY_IMPLANTED`; depois, só contagem). `sealed` em embalagens por apresentação fechada (produto sem separação lacrado/avulso: 422 `sealed`), `loose_qty` na unidade-base, `unit_cost` opcional (sem ele, o saldo fica `estimated`). Desde 13/11/2026, `base_unit` opcional: a unidade em que a tela montou as quantidades; se a unidade do produto mudou (conversão), 409 `UNIT_CHANGED` sem gravar nada. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). No material de uso e consumo, `unit_cost` é ignorado: ele não tem custo.",
        request: `{ "establishment_id": "cl...", "emporio_product_id": "cl...", "sealed": [{ "presentation_id": "cl...", "packages": 3 }], "loose_qty": 2.5, "unit_cost": 9.5, "base_unit": "quilograma" }`,
        response: `201
{ "data": { "total_qty": 32.5, "loose_qty": 2.5, "estimated": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/stock/count",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · o Administrativo só com a chave Fazer contagem de estoque",
        description: "Contagem física: informa o que existe (lacrado por apresentação e avulso) e o motivo (obrigatório, 422 `reason`). Grava um ajuste por estado que mudou, com o saldo anterior e o corrigido. Nunca é compra nem venda. Desde 13/11/2026, `base_unit` opcional: se a unidade do produto mudou, 409 `UNIT_CHANGED`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). No material de uso e consumo, o que a contagem acha a menos é gravado como uso, não como ajuste.",
        request: `{ "establishment_id": "cl...", "emporio_product_id": "cl...", "sealed": [{ "presentation_id": "cl...", "packages": 2 }], "loose_qty": 1, "reason": "Contagem de sexta" }`,
        response: `201
{ "data": { "total_qty": 21, "loose_qty": 1 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/stock/loss",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · o Administrativo só com a chave Registrar perda",
        description: "Perda ou avaria. `reason`: `vencido`, `avaria`, `furto`, `consumo_proprio` ou `outro`. Lacrado: `presentation_id` e `quantity` em embalagens; avulso: `quantity` na unidade-base. Sai pelo custo médio do momento. Acima do saldo: 409 `INSUFFICIENT_STOCK` em `quantity`, salvo loja com estoque negativo liberado. Desde 13/11/2026, `base_unit` opcional: se a unidade do produto mudou, 409 `UNIT_CHANGED`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). Material de uso e consumo não tem perda: 422 `PRODUTO_DE_USO_E_CONSUMO` no campo `emporio_product_id` (use `POST /api/v1/emporio/stock/usage`).",
        request: `{ "establishment_id": "cl...", "emporio_product_id": "cl...", "package_state": "avulso", "quantity": 2, "reason": "avaria", "notes": "Saco rasgado" }`,
        response: `201
{ "data": { "total_qty": 19 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/stock/usage",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Gestor da loja · Vendedor e Administrativo só com a chave Registrar uso de material",
        description: "Registra o uso de um material de uso e consumo: a baixa é só de quantidade, sem custo (o gasto já entrou na compra). `quantity` é na unidade-base, maior que zero, e inteira quando a unidade é `unidade`; `notes` é opcional, até 200 caracteres; recusas 422 no próprio campo. Produto que não é de uso e consumo: 422 `NAO_E_USO_E_CONSUMO` no campo `emporio_product_id`. Acima do saldo: 409 `INSUFFICIENT_STOCK` em `quantity`, salvo loja com estoque negativo liberado. `base_unit` opcional: se a unidade do produto mudou, 409 `UNIT_CHANGED`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE`. Loja fora do vínculo: 404. Entra no Histórico como `estoque.uso`. Devolve a linha de saldo da loja.",
        request: `{ "establishment_id": "cl...", "emporio_product_id": "cl...", "quantity": 2, "notes": "Embalagem do balcão", "base_unit": "unidade" }`,
        response: `201
{ "data": { "establishment_id": "cl...", "emporio_product_id": "cl...", "product_name": "Sacola plástica", "kind": "uso_consumo", "base_unit": "unidade", "total_qty": 98, "average_cost": null, "suggested_cost": null, "stock_value": null }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/stock/limits",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Mínimo e máximo do produto na loja, na unidade-base (`null` limpa). Mínimo maior que o máximo: 422 `max_qty`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha).",
        request: `{ "establishment_id": "cl...", "emporio_product_id": "cl...", "min_qty": 10, "max_qty": 50 }`,
        response: `200
{ "data": { "min_qty": 10, "max_qty": 50, "needs_restock": false, "suggested_qty": 31 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/stock/restock",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Precisa repor: linhas de saldo com saldo menor ou igual ao mínimo, nas lojas visíveis (`?establishment_id=` opcional). Sugestão = máximo menos (saldo mais compras ainda não recebidas); sem máximo, nula. Loja que não é das lojas do produto (Q640) nunca aparece aqui, mesmo com saldo abaixo do mínimo (Q641). O material de uso e consumo não aparece aqui.",
        response: `200
{ "data": [{ "establishment_id": "cl...", "product_name": "Ração Pet", "total_qty": 4, "min_qty": 10, "max_qty": 50, "needs_restock": true, "suggested_qty": 46 }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/stock/restock/to-list",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Gestor da loja",
        description: "Encaminha à Lista de Compra: cria o item com a loja e a quantidade. Já há item pendente desse produto na mesma loja: 409 `ITEM_JA_NA_LISTA`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). Material de uso e consumo não vai para a Lista de compra: 422 `PRODUTO_DE_USO_E_CONSUMO`, sem campo.",
        request: `{ "establishment_id": "cl...", "emporio_product_id": "cl...", "quantity": 46 }`,
        response: `201
{ "data": { "id": "cl...", "establishment_id": "cl...", "quantity": 46, "status": "pendente" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/purchases",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Lista as compras das lojas visíveis ao usuário, da mais recente. Filtros: `establishment_id` (loja fora do vínculo: 404), `status` (`pendente`, `recebida`, `cancelada`), `supplier_id` (era `contact_id`). Paginação (desde 18/11/2026): `page` (padrão 1; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`, pela data da compra; outro valor: 422 em `order`). Sem `page` nem `per_page`, o `limit` antigo (máximo 500) continua valendo como tamanho da primeira página. O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. Cada compra traz `supplier_id`, `supplier_name`, `supplier_kind` (`propriedade` ou `externo`), itens, total e os lançamentos financeiros.",
        response: `200
{ "data": [{ "id": "cl...", "establishment_id": "cl...", "establishment_name": "Loja Centro", "supplier_id": "cl...", "supplier_name": "Distribuidora Boa Safra", "supplier_kind": "externo", "status": "recebida", "freight": 20, "items_total": 200, "total": 220, "payment_kind": "a_vista", "items": [], "entries": [] }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/purchases",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · Fiscal e Administrativo (só a prazo)",
        description: "Cria a compra. `supplier_id` (fornecedor do Empório; antes era `contact_id`, de Contatos) é opcional: de outra conta 404, arquivado 422, ambos no campo `supplier_id`. Data: `AAAA-MM-DD` (vale o meio-dia de Brasília) ou ISO com hora; a que não existe é 422 no próprio campo. Com fornecedor do tipo `propriedade` (uma propriedade do Dono), `payment` é opcional e IGNORADO: a compra entra só com o custo no estoque, `payment_kind` fica nulo e nenhum lançamento nasce. Nos demais casos `payment` é obrigatório (422 `payment`), e a conta a pagar aponta o fornecedor (`emporio_supplier_id`). `operation_key` é obrigatória e única na conta: repetir a chave devolve a compra gravada com 200, sem escrever nada (primeira vez: 201). Cada item traz `presentation_id` (a quantidade é de apresentações) ou só a quantidade na unidade-base, e `item_total`. O frete é rateado pelo valor dos itens e o `unit_cost` sai por unidade-base, frete incluído. Com `received: true` o estoque entra na hora (lacrado ou avulso conforme o produto); senão, só no recebimento. `payment.kind`: `a_vista` (um lançamento pago), `a_prazo` (um a pagar, exige `due_date`) ou `parcelada` (`down_payment` opcional pago mais um a pagar por item de `installments`). Parcelas que não fecham total + frete menos a entrada: 422 `installments`. Item inválido (quantidade zero, valor negativo, fracionado em `unidade`, apresentação de outro produto): 422 `items`. Despesa na categoria \"Mercadorias para revenda\", `related_module` `emporio`. `payment.paid_from` (desde 07/11/2026) diz de onde saiu o dinheiro da parte paga na hora (à vista, ou a entrada da parcelada): `{ establishment_id, cash_register_id? }` (a gaveta do turno aberto da loja da compra) OU `{ bank_account_id }` (a conta; só Gestor da loja, Financeiro, Gerente geral e Dono). Obrigatório quando há parte paga: sem lugar ou com dois, 422 `paid_from`; gaveta de outra loja, 422 `paid_from`; conta arquivada, 422 `paid_from`; turno fechado, `CASH_CLOSED`; gaveta com saldo menor que o valor, 409 `INSUFFICIENT_CASH` (a gaveta nunca fica negativa). Conta bancária com saldo menor: 409 `SALDO_NEGATIVO_CONFIRMAR` no campo `paid_from`, com `error.details` `{ saldo_atual, saldo_resultante }`, sem gravar nada; reenvie o mesmo corpo com `confirmar_saldo_negativo: true` (opcional, boolean, no topo do corpo) para a conta ficar negativa (Q402). Gera um movimento `pagamento_compra` na gaveta ou na conta. A prazo não leva `paid_from`. Máquina usada (item único, pela ficha): 422 `MACHINE_QUANTITY` em `items` (quantidade diferente de 1), 409 `MACHINE_OTHER_STORE` em `establishment_id` e 409 `MACHINE_ALREADY_ENTERED` em `items`. Máquina arquivada: 422 em `items`, como qualquer produto arquivado. Q589: com `purchased_at` num dia passado, a gaveta confere também o saldo no fim de cada dia, daquele até hoje, e o 409 `INSUFFICIENT_CASH` diz o dia (\"Em 20/12 havia R$ X ...\"). Fiscal ou Administrativo com pagamento no ato (à vista ou entrada): 403 em `payment`, \"Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar.\" Compra com parcela a pagar lançada por quem não mexe no dinheiro avisa o Financeiro por push ou WhatsApp. Material de uso e consumo não entra por compra: 422 `PRODUTO_DE_USO_E_CONSUMO` em `items` (ele entra pela nota, com o destino Uso e consumo, ou pela contagem).",
        request: `{ "operation_key": "k-123", "establishment_id": "cl...", "supplier_id": null, "purchased_at": "2026-10-27T12:00:00.000Z", "received": true, "freight": 20, "items": [{ "emporio_product_id": "cl...", "presentation_id": "cl...", "quantity": 4, "item_total": 200 }], "payment": { "kind": "a_vista", "paid_from": { "bank_account_id": "cl..." } } }`,
        response: `201
{ "data": { "id": "cl...", "status": "recebida", "total": 220, "items": [{ "base_quantity": 40, "unit_cost": 5.5 }], "entries": [{ "amount": 220, "status": "paid" }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/purchases/:id",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Uma compra com itens e lançamentos. Compra de loja fora do vínculo do usuário: 404.",
        response: `200
{ "data": { "id": "cl...", "status": "pendente", "received_at": null, "items": [], "entries": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/purchases/by-invoice-key/:chave",
        auth: "Sessão · emporio:read · perfil emporio · quem recebe compra na loja (o Caixa e o Financeiro não) · e Fiscal e Administrativo",
        description: "Acha a compra que a nota gerou, pela chave de acesso (normalizada como nas Notas recebidas). Devolve `nota` (`id`, `numero`, `serie`, `emitida_em`) e `compra` (a mesma de `GET /purchases/:id`), pendente, recebida ou cancelada. Só lê: quem recebe é `POST /purchases/:id/receive`. Todas as recusas levam o campo `chave`: 422 `CHAVE_INVALIDA`; 422 `CHAVE_DE_NFSE` (chave de 50, de nota de serviço: ela não gera compra de mercadoria); 404 `NOTA_NAO_ENCONTRADA` (inclusive nota de outro tenant); 409 `NOTA_PENDENTE`, `NOTA_DESCARTADA` e `NOTA_SEM_COMPRA` (sem valor, itens nem fornecedor); 404 `NOTA_DE_OUTRA_LOJA` (a compra é de loja fora do vínculo do usuário).",
        response: `200
{ "data": { "nota": { "id": "cl...", "numero": 1234, "serie": 1, "emitida_em": "2026-11-10T13:30:00.000Z" }, "compra": { "id": "cl...", "status": "pendente", "received_at": null, "items": [], "entries": [] } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/purchases/:id/receive",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · e Fiscal e Administrativo",
        description: "Recebe a compra inteira (`received_at` opcional, padrão agora; `AAAA-MM-DD` vale o meio-dia de Brasília, e data que não existe é 422 em `received_at`) e dá entrada no estoque. Já recebida: 409 `ALREADY_RECEIVED`. Cancelada: 409 `PURCHASE_CANCELED`.",
        request: `{ "received_at": "2026-10-28T09:00:00.000Z" }`,
        response: `200
{ "data": { "id": "cl...", "status": "recebida", "received_at": "2026-10-28T09:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/purchases/:id/cancel",
        auth: "Sessão · emporio:write · só OWNER e ADMIN (403 `FORBIDDEN`) · Fiscal e Administrativo só na compra que lançaram",
        description: "Cancela a compra com `reason`: cancela as contas a pagar e marca como canceladas as movimentações de estoque. Nada é apagado. O que foi pago no próprio lançamento (à vista ou entrada) é estornado junto, e o dinheiro volta para onde saiu: `refund_total` é o total lido em `undo-preview`; ausente ou diferente, 409 `REFUND_CHANGED` com o atual em `details.refund_total`. Pagamento feito depois, pelo A pagar: 409 `PURCHASE_HAS_PAYMENT`. Saída já conferida com o banco: 409 `PAYMENT_RECONCILED`. Compra antiga sem saída de caixa registrada: 409 `PURCHASE_PAYMENT_UNTRACKED`. Paga da gaveta sem caixa aberto na loja: 409 `CASH_CLOSED`. Já cancelada: 409 `ALREADY_CANCELED`. Compra de máquina usada já vendida: 409 `MACHINE_SOLD`. Fiscal ou Administrativo em compra de outra pessoa ou com pagamento: 403, \"Você só cancela a compra que lançou e que ainda não tem pagamento.\"",
        request: `{ "reason": "Fornecedor não entregou", "refund_total": 100 }`,
        response: `200
{ "data": { "id": "cl...", "status": "cancelada", "canceled_reason": "Fornecedor não entregou" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/purchases/:id/undo-preview",
        auth: "Sessão · emporio:read · quem pode cancelar a compra (403 `FORBIDDEN`) · Fiscal e Administrativo só na compra que lançaram",
        description: "O dinheiro que volta se a compra for cancelada agora: só o que foi pago no próprio lançamento, uma linha por lugar e dia. Da conta bancária, a volta entra no dia do pagamento (hoje, se o financeiro daquele mês está fechado); da gaveta, hoje. Sem nada a voltar: lista vazia e total 0. Compra de outro tenant ou de outra loja: 404.",
        response: `200
{ "data": { "refunds": [{ "place": { "kind": "conta", "id": "cl...", "name": "Conta principal" }, "amount": 100, "occurred_on": "2026-12-20" }], "refund_total": 100 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/products/:id/composition",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "A composição do produto (uma por produto), ou `null` se não tiver. Cada item traz o nome e a unidade-base do componente.",
        response: `200
{ "data": { "emporio_product_id": "cl...", "reference_qty": 100, "yield_pct": null, "items": [{ "component_emporio_product_id": "cl...", "name": "Milho", "base_unit": "quilograma", "quantity": 65 }] }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/products/:id/composition",
        auth: "Sessão · emporio:write · OWNER e ADMIN",
        description: "Define a composição, substituindo a anterior inteira. `reference_qty` é a quantidade do produto final (na unidade-base) que os itens rendem; `yield_pct` é opcional (acima de 0 até 100, vazio = 100). Componente repetido, igual ao produto, que leve de volta a ele por qualquer caminho (ciclo), arquivado, com quantidade zero ou fracionado em unidade-base `unidade`: 422 `items`. Não movimenta estoque. OPERADOR: 403. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). Material de uso e consumo não entra na produção, nem como produto nem como componente: 422 `PRODUTO_DE_USO_E_CONSUMO`, sem campo.",
        request: `{ "reference_qty": 100, "yield_pct": 95, "items": [{ "component_emporio_product_id": "cl...", "quantity": 65 }, { "component_emporio_product_id": "cl...", "quantity": 35 }] }`,
        response: `200
{ "data": { "emporio_product_id": "cl...", "reference_qty": 100, "yield_pct": 95, "items": [{ "component_emporio_product_id": "cl...", "name": "Milho", "base_unit": "quilograma", "quantity": 65 }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/products/:id/composition/from-recipe",
        auth: "Sessão · emporio:write · OWNER e ADMIN",
        description: "Cria a composição a partir da Calculadora de receita (Q114). Quantidades em quilo: produto final que não é medido em quilo dá 422 `emporio_product_id`, e componente que não é medido em quilo dá 422 `items` (\"{nome} é medido em {unidade}; a receita só casa com produto medido em quilo.\"). Se o produto já tem composição e `replace` não for `true`: 409 `COMPOSITION_EXISTS` no campo `replace`. O resto (ciclo, componente repetido, arquivado) é o do PUT da composição. O rendimento fica vazio e nada mexe no estoque. OPERADOR: 403. Material de uso e consumo não entra na produção, nem como produto nem como componente: 422 `PRODUTO_DE_USO_E_CONSUMO`, sem campo.",
        request: `{ "reference_qty": 10, "items": [{ "component_emporio_product_id": "cl...", "quantity": 6.5 }], "replace": false }`,
        response: `200
{ "data": { "emporio_product_id": "cl...", "reference_qty": 10, "yield_pct": null, "items": [{ "component_emporio_product_id": "cl...", "name": "Milho", "base_unit": "quilograma", "quantity": 6.5 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/first-steps",
        auth: "Sessão · emporio:read · OWNER e ADMIN · perfil emporio · recurso `emporio` liberado",
        description: "Primeiros passos por loja do usuário (Q116). Cada passo traz `key`, `essential`, `done`, `detail` (quando houver) e o `href` do formulário. Essenciais: `preco`, `estoque_inicial` (sem implantação ou com produto sem custo), `saldo_caixa`, `taxa_cartao` (só aparece se a loja já vendeu no cartão) e `despesa_fixa`; recomendados: `minimo_maximo` e `conta_pix`. `complete` é verdadeiro quando todos os essenciais de todas as lojas estão feitos. Cada loja traz também `sem_gestor` (Q132): `{ essential: false, message: \"Defina um Gestor para a <loja>\", href: \"/emporio/equipe\" }` quando a loja não tem Gestor ativo e quem pergunta é o dono ou o gerente geral; senão `null`. Nunca entra em `complete`. Abaixo de ADMIN: 403 `FORBIDDEN`.",
        response: `200
{ "data": { "complete": false, "establishments": [{ "establishment_id": "cl...", "name": "Loja Centro", "steps": [{ "key": "preco", "essential": true, "done": true, "href": "/emporio/produtos" }, { "key": "estoque_inicial", "essential": true, "done": false, "detail": "3 produtos sem custo", "href": "/emporio/produtos" }] }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/team",
        auth: "Sessão · emporio:read · só o dono e o gerente geral (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "A Equipe do Empório (Q118, Q190): em `users`, os ativos da equipe (quem tem `emporio_role`: `gerente_geral`, `financeiro`, `fiscal`, `administrativo`, `gestor`, `vendedor` ou `caixa`) mais o Dono (`emporio_role` nulo), com `role`, `emporio_only`, `emporio_keys`, `establishment_ids` e `has_pin` (booleano: tem PIN de autorização de desconto; o PIN e o hash nunca saem); em `inactive_users`, os desativados da equipe, no mesmo formato, para o Reativar. Os usuários do Tibé (sem função) não aparecem. `seats` é o limite da equipe do Empório (50 por conta), não o do plano. Vêm também as lojas não arquivadas para a tela.",
        response: `200
{ "data": { "users": [{ "id": "cl...", "name": "Ana", "email": "ana@loja.com", "phone": null, "role": "OPERADOR", "emporio_role": "vendedor", "emporio_only": false, "emporio_keys": ["perda"], "establishment_ids": ["cl..."], "has_pin": false }], "inactive_users": [], "seats": { "used": 3, "limit": 50, "has_room": true }, "establishments": [{ "id": "cl...", "name": "Loja Centro" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/team",
        auth: "Sessão · emporio:write · só o dono e o gerente geral",
        description: "Cadastra alguém na equipe: cria o usuário (convite, com senha temporária mostrada uma única vez) e grava função, lojas e chaves. O papel da conta acompanha: gerente geral é ADMIN, as outras funções são OPERADOR. Email já usado: 409 `DUPLICATE_EMAIL` em `email`. Equipe do Empório cheia (50 ativos; o limite do plano não conta aqui, Q190): 422 `SEAT_LIMIT_REACHED`. Recusas 422 `VALIDATION_ERROR` no campo: `emporio_role` fora da lista, `establishment_ids` vazio ou com loja inexistente ou arquivada (gestor e vendedor), `emporio_keys` em quem não é vendedor nem administrativo, ou com chave desconhecida. As lojas do gerente geral são ignoradas. `emporio_only` é aceito e ignorado (Q190): toda a equipe é só do Empório, e o gerente geral grava sempre `true`. Funções: `gerente_geral`, `financeiro`, `fiscal`, `administrativo`, `gestor`, `vendedor` e `caixa`. Gerente geral, Financeiro, Fiscal e Administrativo valem em todas as lojas: `establishment_ids` é ignorado e `emporio_only` grava `true`. Fiscal (Q606): dá entrada em notas e compras a prazo, lança contas a pagar pendentes, cadastra fornecedor e produto e consulta vendas e orçamentos; não paga, não recebe e não vê caixa: rota de leitura fora disso responde 403 `FORBIDDEN`. Administrativo: faz o que o Fiscal faz, e também vende, faz orçamento, recebe fiado, recebe transferência de estoque, muda o pedido para entrega e consulta Caixa e Fiado, sem ver saldos e operando só o turno que abriu; além disso, só o que as chaves marcadas liberam. Entre as chaves está `registrar_uso` (Registrar uso de material).",
        request: `{ "name": "Ana", "email": "ana@loja.com", "emporio_role": "vendedor", "establishment_ids": ["cl..."], "emporio_keys": ["perda", "contagem"] }`,
        response: `201
{ "data": { "id": "cl...", "temp_password": "Xy9k2Qmz" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/team/:userId",
        auth: "Sessão · emporio:write · só o dono e o gerente geral",
        description: "Altera função, lojas ou chaves (os ausentes ficam como estão, salvo a regra da troca): virar vendedor zera as chaves, virar gerente geral limpa as lojas e as chaves; o que vier no mesmo pedido vale. O papel da conta acompanha. `emporio_only` é aceito e ignorado (Q190): gerente geral, financeiro, fiscal e administrativo gravam `true`, as outras funções `false`, e toda a equipe é só do Empório. O dono como alvo: 403. O gerente geral não altera nenhum ADMIN da conta (outro gerente geral inclusive): 403. Usuário de outra conta ou inexistente: 404. Usuário do Tibé (sem função no Empório): 409 `NOT_EMPORIO_TEAM`, porque a Equipe não dá função a ele (Q190). Desativado: 409 `INACTIVE` (reative antes). As mesmas recusas 422 do cadastro. Virar Financeiro, Fiscal ou Administrativo também limpa as lojas e grava `emporio_only` `true`; as chaves são zeradas, salvo as que vierem no pedido para o Administrativo.",
        request: `{ "emporio_role": "gestor", "establishment_ids": ["cl..."] }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/team/:userId",
        auth: "Sessão · emporio:write · só o dono e o gerente geral",
        description: "Tira a pessoa da equipe (Q190): DESATIVA o usuário e guarda função, chaves, `emporio_only` e lojas, para o Reativar devolver como estava. Ela não vira usuária do Tibé, e a sessão dela deixa de valer no request seguinte (401 na API, login no painel). Recusas: dono 403, gerente geral sobre qualquer ADMIN da conta 403, 404, usuário do Tibé 409 `NOT_EMPORIO_TEAM`, já desativado 409 `ALREADY_INACTIVE`.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/team/:userId/reactivate",
        auth: "Sessão · emporio:write · só o dono e o gerente geral",
        description: "Reativa quem foi tirado da equipe (Q190), com a função, as chaves e as lojas que tinha. Ocupa vaga no limite da equipe do Empório (50 ativos): cheia, 422 `SEAT_LIMIT_REACHED`. Recusas: dono 403, gerente geral sobre qualquer ADMIN da conta 403, 404, usuário do Tibé 409 `NOT_EMPORIO_TEAM`, já ativo 409 `ALREADY_ACTIVE`.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/team/:userId/pin",
        auth: "Sessão · emporio:write · só o dono e o gerente geral",
        description: "Apaga o PIN de autorização de um membro da equipe (esqueceu, ou saiu da função); a pessoa cadastra outro em `PUT /api/v1/me/emporio-pin`. O hash nunca sai em resposta nenhuma: a Equipe só mostra `has_pin`. Recusas: dono como alvo 403 (o dono tem o PIN dele e ninguém o apaga pela Equipe); gerente geral sobre ADMIN 403; usuário inexistente ou de outra conta 404 `NOT_FOUND`. Registra `equipe.pin_apagar` no Histórico.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/team/:userId/close-permissions",
        auth: "Sessão · emporio:write · só o dono (403 `FORBIDDEN` para os demais, inclusive o gerente geral)",
        description: "Entrega 6a (C105, C112): diz quais das quatro permissões de fechar e reabrir mês o Financeiro NÃO tem. Corpo: `denied`, lista com `fechar_financeiro`, `reabrir_financeiro`, `fechar_economico` e `reabrir_economico` (valor desconhecido: 422 `denied`); lista vazia devolve as quatro. Todo Financeiro nasce com as quatro. O alvo precisa ser Financeiro: outra função devolve 409 `NOT_FINANCEIRO`. Dono como alvo: 403; usuário inexistente ou de outra conta: 404. O Dono sempre pode fechar e reabrir, e os outros papéis nunca. Registra `equipe.permissoes_fechamento` no Histórico (só quando algo mudou). `GET /api/v1/emporio/team` traz `emporio_close_denied` em cada pessoa.",
        request: `{ "denied": ["reabrir_financeiro"] }`,
        response: `200
{ "data": { "id": "cl...", "denied": ["reabrir_financeiro"] }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/me/emporio-pin",
        auth: "Sessão (sem módulo) · só o dono, o gerente geral e o gestor do Empório (403 `FORBIDDEN`)",
        description: "Define ou troca o PRÓPRIO PIN de autorização de desconto, confirmando a senha de login. Corpo: `pin` (de 4 a 6 números) e `password` (a senha atual). O PIN é guardado só como hash e nunca volta. Recusas: 422 `VALIDATION_ERROR` em `pin` (fora de 4 a 6 números) ou `password` (vazia); 422 `INVALID_PASSWORD` em `password`; depois de 5 senhas erradas, 429 `PASSWORD_LOCKED` em `password` por 15 minutos; 403 `FORBIDDEN` para quem não é dono, gerente geral nem gestor.",
        request: `{ "pin": "4821", "password": "minha-senha" }`,
        response: `200
{ "data": { "has_pin": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/customers",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor, vendedor e caixa da loja, e administrativo · perfil emporio · recurso `emporio` liberado",
        description: "Cadastra o cliente do Empório, na tabela própria do Empório (o cliente não aparece em Contatos, e o contato da fazenda não aparece no Empório). Exige tipo (`person_kind`: `pf` ou `pj`), nome e telefone; na PJ, também o CNPJ e o endereço principal completo (CEP, rua, número, bairro, `city` e UF). Faltando, 422 no campo, com a frase do campo (\"Informe o telefone.\", \"Informe o CEP do endereço principal.\"). CPF e CNPJ, quando vêm, precisam ser válidos (o CNPJ alfanumérico entra em maiúscula). Documento repetido entre os clientes da conta: 409 `DUPLICATE_DOCUMENT` em `document`, com o nome de quem já tem (e \"desarquive em Clientes\" quando arquivado). O resto (inscrição estadual, nascimento da PF, responsável da PJ, endereço de entrega, `notes`) é opcional.",
        request: `{ "name": "Maria Souza", "person_kind": "pf", "phone": "34 99999-0000" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Maria Souza", "person_kind": "pf", "document": null, "phone": "34 99999-0000", "archived": false, "incomplete": false, "fixed": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/customers",
        auth: "Sessão · emporio:read · dono, gerente geral, gestor, vendedor e caixa da loja, e administrativo · perfil emporio · recurso `emporio` liberado",
        description: "A lista de clientes do Empório: o Consumidor final primeiro, depois por nome. Query: `q` (nome sem acento, CPF/CNPJ ou telefone, por pedaço; com só números, a busca começa em 3), `archived=1` (inclui os arquivados; sem ele, só os ativos), `page` e `per_page` (padrão 50, máximo 100). `meta` traz `total`, `page`, `per_page` e `poucos_digitos` (verdadeiro quando `q` tem só 1 ou 2 números: `data` vem vazio).",
        response: `200
{ "data": [{ "id": "cl...", "name": "Maria Souza", "person_kind": "pf", "document": null, "phone": "34 99999-0000", "incomplete": false, "fixed": false, "archived": false }], "meta": { "total": 1, "page": 1, "per_page": 50, "poucos_digitos": false } }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/customers/search",
        auth: "Sessão · emporio:read · dono, gerente geral, gestor, vendedor e caixa da loja, e administrativo · perfil emporio · recurso `emporio` liberado",
        description: "A busca de cliente do balcão (a janela \"Escolher cliente\"). Query: `q` (nome sem acento, ou pedaço do CPF/CNPJ ou do telefone sem DDD e sem DDI; só números começam a buscar com 3, e com 1 ou 2 `data` vem vazio e `meta.poucos_digitos` é verdadeiro), `id` (ignora `q` e devolve 0 ou 1 cliente ativo, o Consumidor final inclusive, com `fixed` verdadeiro), `page` e `per_page` (padrão 20, máximo 50; valor inválido vira o padrão). Só clientes ativos; o Consumidor final fica fora da busca por texto. Ordem por nome. Cada item traz o cadastro inteiro (documento, telefone, endereço principal e de entrega, `system_key`, `incomplete`, `fixed`) e `ultima_compra`: a venda concluída mais recente do cliente nas lojas que o usuário enxerga (`em` e `valor`), ou `null` sem venda. `meta`: `total`, `page`, `per_page`, `poucos_digitos`.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Maria Souza", "person_kind": "pf", "document": "52998224725", "phone": "34 99876-1234", "address_zip": null, "address_street": null, "address_number": null, "address_complement": null, "address_district": null, "city": null, "address_state": null, "delivery_zip": null, "delivery_street": null, "delivery_number": null, "delivery_complement": null, "delivery_district": null, "delivery_city": null, "delivery_state": null, "system_key": null, "incomplete": false, "fixed": false, "ultima_compra": { "em": "2026-11-06T14:00:00.000Z", "valor": 80 } }], "meta": { "total": 1, "page": 1, "per_page": 20, "poucos_digitos": false } }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/customers/:id",
        auth: "Sessão · emporio:read · dono, gerente geral, gestor, vendedor e caixa da loja, e administrativo · perfil emporio · recurso `emporio` liberado",
        description: "A ficha do cliente do Empório: o cadastro (os mesmos campos do POST, mais `archived`, `incomplete` e `fixed`, este verdadeiro no Consumidor final) e o histórico de compras das lojas que o usuário enxerga. `incomplete` é verdadeiro quando falta algo do que o tipo exige (o cliente antigo, só com nome, por exemplo). `resumo`: `total_comprado` (vendas concluídas, menos o devolvido), `ultima_compra_em`, `vendas_ativas` e, desde 17/11/2026, `em_aberto` (fiado aberto, cheques em carteira e boletos abertos), `vencido` (a parte do em aberto com data antes de hoje) e `recebido` (dinheiro, PIX e cartão da venda, fiado recebido, boleto pago e cheque compensado, menos a devolução em dinheiro; venda cancelada fora), todos nas lojas que o usuário enxerga. Desde 23/11/2026 traz também `credito_franqueado` (Q386): quanto do `recebido` é crédito do franqueado, só das vendas concluídas sem nada em aberto (fiado, boleto, cheque em carteira, recebimento agendado ou acordo de fiado com parcela aberta), líquido do devolvido delas. Conta só as vendas em que o cliente pagou o crédito (`franchisee_credit_charged` verdadeiro, Q504); a venda feita em 15/12/2026, em que a loja pagou o crédito, fica fora. Zero sem crédito. `vendas` (até 100, a mais nova primeiro): número, data, loja, `situacao` (`ativa`, `cancelada`, `trocada` ou `devolvida`), total, formas de pagamento, vendedor e itens. `orcamentos` (até 50): número, data, loja, valor e `situacao` (`aberto`, `vencido` ou `faturado`). O arquivado mantém a ficha inteira. Inexistente ou de outra conta: 404 \"Cliente não encontrado.\".",
        response: `200
{ "data": { "id": "cl...", "name": "Maria Souza", "person_kind": "pf", "document": null, "phone": "34 99999-0000", "archived": false, "incomplete": false, "fixed": false, "resumo": { "total_comprado": 40, "ultima_compra_em": "2026-11-06T14:00:00.000Z", "vendas_ativas": 2 }, "vendas": [{ "id": "cl...", "numero": "000012", "sold_at": "2026-11-06T14:00:00.000Z", "loja": "Loja Centro", "situacao": "ativa", "total": 10, "formas": ["dinheiro"], "vendedor": "Ana", "itens": [{ "produto": "Sal", "apresentacao": "Quilo", "quantity": 1, "total": 10 }] }], "orcamentos": [{ "id": "cl...", "numero": "000003", "created_at": "2026-11-06T14:00:00.000Z", "loja": "Loja Centro", "valor": 20, "situacao": "aberto" }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/customers/:id/receipts",
        auth: "Sessão · emporio:read · dono, gerente geral, gestor, vendedor e caixa da loja, e administrativo · perfil emporio · recurso `emporio` liberado",
        description: "Os recebimentos do cliente (frente A), do mais recente ao mais antigo, nas lojas que o usuário enxerga: dinheiro, PIX e cartão da venda (na data dela), fiado recebido, boleto pago e cheque (em qualquer situação, com `check_status`; só o compensado entra no `resumo.recebido` da ficha). Venda cancelada fica fora. Query: `before` (AAAA-MM-DD, só vêm os de antes desse dia; também aceita o `next_before` da página anterior) e `limit` (1 a 100, padrão 20). `next_before` (`AAAA-MM-DD_id` do último item, para não perder os do mesmo dia) é o `before` da página seguinte e vem nulo quando acabou. Cada item: `id`, `kind` (`dinheiro`, `pix`, `cartao`, `fiado`, `boleto`, `cheque`, e `devolucao` para o dinheiro devolvido, com `amount` negativo: a lista soma o mesmo que `resumo.recebido`), `occurred_on`, `customer_id`, `customer_name`, `sale_id`, `sale_number`, `establishment_id`, `establishment_name`, `amount` e `scheduled` (verdadeiro na baixa com data depois de hoje: fiado pelo dia do recebimento, boleto pelo dia da baixa (`paid_on`, a data em que caiu), cheque compensado pelo `cleared_at`; a agendada não soma no `resumo.recebido`). Todo item traz `reversal_must_be_whole`: verdadeiro no fiado cuja baixa teve juros, multa, outros encargos ou desconto (só se estorna inteira), falso nos demais. Dado inválido: 422 em `before` ou `limit`; cliente inexistente ou de outra conta: 404. Todo item traz `discount_amount` e `charges_amount` (juros mais multa mais outros encargos) da baixa do fiado, em reais, e zero nos demais.",
        response: `200
{ "data": { "items": [{ "id": "cl...", "kind": "pix", "occurred_on": "2026-11-06", "customer_id": "cl...", "customer_name": "Maria Souza", "sale_id": "cl...", "sale_number": 12, "establishment_id": "cl...", "establishment_name": "Loja Centro", "amount": 40, "scheduled": false, "reversal_must_be_whole": false }], "next_before": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/customers/:id/delivery-options",
        auth: "Sessão · emporio:read · quem vende na loja (Dono, Gerente geral, Gestor, Vendedor, Caixa e Administrativo) · perfil emporio · recurso `emporio` liberado",
        description: "Os endereços que o pedido para entrega pode usar com este cliente. `principal` (o endereço do cadastro) e `cadastro_entrega` (o endereço de entrega do cadastro; nulo quando não há nenhum dos sete campos) trazem `endereco`, `linha` (uma frase pronta) e `completo` (CEP, rua, número, bairro, cidade e UF preenchidos). `fixed` é verdadeiro no Consumidor final. `falta_no_cliente` é nulo quando o cliente serve para entrega; senão traz `code` e `message` (\"Para entrega, informe o CPF do cliente.\", a do Consumidor final, ou o cadastro incompleto). O arquivado é lido normalmente. Inexistente ou de outra conta: 404 \"Cliente não encontrado.\".",
        response: `200
{ "data": { "customer_id": "cl...", "fixed": false, "falta_no_cliente": null, "principal": { "endereco": { "zip": "38400000", "street": "Rua A", "number": "10", "complement": null, "district": "Centro", "city": "Uberlândia", "state": "MG" }, "linha": "Rua A, 10, Centro, Uberlândia/MG, CEP 38400-000", "completo": true }, "cadastro_entrega": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/customers/:id/archive",
        auth: "Sessão · emporio:write · dono, gerente geral e gestor da loja (vendedor e caixa: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Arquiva (`{ \"archived\": true }`, o padrão) ou desarquiva o cliente do Empório. O arquivado sai das listas e das escolhas (venda para ele: 422 \"Escolha um cliente ativo.\"), mas a ficha e as vendas continuam. Recusas: Consumidor final 422 (\"O Consumidor final é fixo e não pode ser editado nem arquivado.\"), inexistente ou de outra conta 404. Grava `cliente.arquivar` ou `cliente.desarquivar` no Histórico.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "name": "Maria Souza", "archived": true, "incomplete": false, "fixed": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/customers/:id",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor, vendedor e caixa da loja, e administrativo · perfil emporio · recurso `emporio` liberado",
        description: "Edita (e completa) o cadastro do cliente do Empório. Chave ausente mantém o que o cliente tem; `null` limpa. O resultado inteiro é conferido como no POST, então só se grava o cadastro completo para o tipo (422 no primeiro campo que falta, sem gravar nada). Trocar para PJ exige CNPJ e endereço; trocar para PF limpa o responsável. Recusa o Consumidor final (\"O Consumidor final é fixo e não pode ser editado nem arquivado.\") e o cliente arquivado (422); inexistente ou de outra conta: 404.",
        request: `{ "person_kind": "pf", "phone": "34 99999-0000" }`,
        response: `200
{ "data": { "id": "cl...", "name": "Cliente Antigo", "person_kind": "pf", "document": null, "phone": "34 99999-0000", "incomplete": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/customers/:id/credit",
        auth: "Sessão · emporio:read · quem vende na loja (Caixa e Administrativo incluídos, que precisam ver o bloqueio no balcão), Gestor, Financeiro, Gerente geral e Dono; quem não passa em dinheiro só vê as lojas dele em owed_by_store e releases · perfil emporio · recurso `emporio` liberado",
        description: "A ficha de crédito do fiado do cliente. `status`: `em_dia`, `no_limite` ou `bloqueado_por_atraso`. `fiado_limit`, `fiado_due_days` e `fiado_due_day` são o que está gravado no cliente (`null` = vale o padrão da conta). `limit` é o limite que vale e `limit_source` de onde veio (`cliente`, `conta` ou `nenhum`). `due_rule` é a regra do prazo (`kind` `dias` com `source` `cliente` ou `conta`, ou `dia_do_mes` do cliente) e `suggested_due_date` o vencimento que uma venda em fiado teria hoje (AAAA-MM-DD). `owed_total` é o fiado em aberto, `overdue_total` o vencido, `available` o que ainda cabe no limite (`null` sem limite) e `oldest_overdue` o vencimento mais antigo e os dias de atraso (`null` sem atraso); \"vencido\" é o dia de São Paulo. `block_after_days` é o da conta. `last_charged_at` é a última cobrança registrada. Os totais e o bloqueio somam todas as lojas; Vendedor e Gestor veem `owed_by_store` e `releases` só das lojas deles. `releases`: as liberações pontuais, a mais nova primeiro. Inexistente ou de outra conta: 404.",
        response: `200
{ "data": { "customer_id": "cl...", "customer_name": "Zé da Silva", "phone": "34 99876-1234", "phone_whatsapp": "5534998761234", "fiado_limit": 1500, "fiado_due_days": 45, "fiado_due_day": null, "status": "bloqueado_por_atraso", "limit": 1500, "limit_source": "cliente", "due_rule": { "kind": "dias", "value": 45, "source": "cliente" }, "suggested_due_date": "2026-12-23", "block_after_days": 15, "owed_total": 320, "overdue_total": 320, "available": 1180, "oldest_overdue": { "due_date": "2026-10-19", "days": 20 }, "owed_by_store": [{ "establishment_id": "cl...", "establishment_name": "Loja Centro", "owed": 320, "overdue": 320 }], "releases": [{ "id": "cl...", "establishment_id": "cl...", "establishment_name": "Loja Centro", "released_by_name": "Ana", "reason": "Pagou metade hoje", "valid_until": "2026-11-09T02:59:59.999Z", "consumed_sale_id": null, "consumed_at": null, "created_at": "2026-11-08T14:00:00.000Z" }], "last_charged_at": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/customers/:id/credit",
        auth: "Sessão · emporio:write · só o Financeiro, o Gerente geral e o Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Define o limite e o prazo do fiado de um cliente. Chave ausente mantém; `null` limpa (volta ao padrão da conta). `fiado_limit`: de 0 a 99999999.99 (zero: o cliente não compra fiado). `fiado_due_days`: 1 a 365. `fiado_due_day`: dia fixo do mês, 1 a 31. Dias e dia fixo não valem juntos: mandar os dois, ou um quando o cliente já tem o outro, é 422 em `fiado_due_day`; para trocar, limpe um com `null` no mesmo corpo. Recusa 422 no campo; inexistente ou de outra conta: 404. Devolve a ficha de crédito, como o GET. Entra no Histórico como `fiado.limite` e `fiado.prazo`.",
        request: `{ "fiado_limit": 1500, "fiado_due_days": 45 }`,
        response: `200
{ "data": { "customer_id": "cl...", "customer_name": "Zé da Silva", "phone": "34 99876-1234", "phone_whatsapp": "5534998761234", "fiado_limit": 1500, "fiado_due_days": 45, "fiado_due_day": null, "status": "em_dia", "limit": 1500, "limit_source": "cliente", "due_rule": { "kind": "dias", "value": 45, "source": "cliente" }, "suggested_due_date": "2026-12-23", "block_after_days": 15, "owed_total": 0, "overdue_total": 0, "available": 1500, "oldest_overdue": null, "owed_by_store": [], "releases": [], "last_charged_at": null }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/customers/:id/credit/releases",
        auth: "Sessão · emporio:write · Gestor da loja, Gerente geral e Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "O Gestor libera UMA venda em fiado para o cliente bloqueado ou no limite, só na loja informada e só até o fim do dia de São Paulo. `establishment_id` (422 se faltar) e `reason` (3 a 300 caracteres, 422 em `reason`). Já existe liberação válida do cliente nessa loja: 409 `LIBERACAO_JA_EXISTE` em `establishment_id`. A liberação é consumida pela primeira venda em fiado que a usar (`POST /api/v1/emporio/sales`); a venda não é aberta por este endpoint. `operation_key` é aceita e ignorada. Entra no Histórico como `fiado.liberar`.",
        request: `{ "establishment_id": "cl...", "reason": "Pagou metade hoje" }`,
        response: `201
{ "data": { "id": "cl...", "customer_id": "cl...", "establishment_id": "cl...", "establishment_name": "Loja Centro", "released_by_name": "Ana", "reason": "Pagou metade hoje", "valid_until": "2026-11-09T02:59:59.999Z", "consumed_sale_id": null, "created_at": "2026-11-08T14:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/customers/:id/collections",
        auth: "Sessão · emporio:write · só o Financeiro, o Gerente geral e o Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Registra que o cliente foi cobrado pelo WhatsApp do aparelho. Não envia nada: só grava a cobrança no Histórico (`fiado.cobrar`), de onde sai o `last_charged_at`. `establishment_id` (opcional) restringe o vencido e os dias àquela loja (inexistente: 404); `message` (opcional, até 1000 caracteres) guarda o texto enviado. Cliente sem fiado vencido: 422 `SEM_FIADO_VENCIDO` em `customer_id`.",
        request: `{ "establishment_id": "cl...", "message": "Olá, Zé! Consta um fiado vencido." }`,
        response: `201
{ "data": { "charged_at": "2026-11-08T14:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/customers/:id/agreements",
        auth: "Sessão · emporio:read · quem vende na loja (Caixa e Administrativo incluídos), Financeiro, Gerente geral e Dono · perfil emporio · recurso `emporio` liberado",
        description: "Os acordos de fiado do cliente, do mais novo ao mais antigo, com tudo calculado na leitura. `total` é o combinado e nunca muda; `open_total` é o que falta (a soma do aberto das parcelas, inclusive parcela extra de cheque devolvido); `status` é `ativo`, `quitado` ou `desfeito` (acordo desfeito: `open_total` 0, todas as parcelas `desfeita` e `origins` com as dívidas que tinham entrado nele). Também vêm `undone_at`, `undone_reason` e `can_undo` (verdadeiro só sem movimento). `installments`: `number`, `due_date`, `amount`, `paid`, `open` e `status` (`paga`, `em_dia`, `vencida`, `abatida`, a parcela zerada por devolução com abatimento no fiado, ou `desfeita`, a parcela de acordo desfeito). `origins`: as contas de fiado que entraram no acordo, cada uma com `entry_id`, `sale_id` e `sold_at` (nulos na conta que não veio de venda) e `amount` (o que ainda devia quando entrou). `origins_kept` é falso só no acordo desfeito antes de as dívidas de origem serem guardadas, e aí `origins` vem vazio. Cliente inexistente ou de outra conta: 404.",
        response: `200
{ "data": [{ "id": "cl...", "customer_id": "cl...", "created_at": "2026-11-08T14:00:00.000Z", "created_by": "Marcos", "total": 600, "notes": "Acordo em duas parcelas", "installments": [{ "entry_id": "cl...", "number": 1, "due_date": "2026-11-08T00:00:00.000Z", "amount": 300, "paid": 300, "open": 0, "status": "paga" }, { "entry_id": "cl...", "number": 2, "due_date": "2026-12-08T00:00:00.000Z", "amount": 300, "paid": 0, "open": 300, "status": "em_dia" }], "origins": [{ "entry_id": "cl...", "sale_id": "cl...", "sold_at": "2026-10-27T15:00:00.000Z", "amount": 600 }], "origins_kept": true, "open_total": 300, "status": "ativo" }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/customers/:id/agreements",
        auth: "Sessão · emporio:write · só o Financeiro e o Dono (ação `acordo`; o Gerente geral e os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Faz o acordo de fiado (Q230, Q233): as contas escolhidas em `entry_ids` viram um acordo, pago em parcelas sem juros. A soma das parcelas tem de ser igual ao aberto das contas escolhidas e nenhuma parcela vence antes de hoje (422 `installments`, código `PARCELAS_NAO_BATEM` ou `VALIDATION_ERROR`). Conta que não está mais em aberto, que é de outro cliente ou que já está em outro acordo: 422 `entry_ids`, código `ACORDO_SEM_ORIGEM`. `notes` opcional (até 500 caracteres). As contas de origem saem do fiado em aberto (a venda continua ligada ao acordo e não se cancela: 409 `VENDA_EM_ACORDO`) e cada parcela é cobrada, recebida e bloqueia o cliente por atraso como o fiado. Só dá para desfazer sem movimento (`POST .../agreements/:agreementId/undo`). Entra no Histórico como `fiado.acordo`.",
        request: `{ "entry_ids": ["cl..."], "installments": [{ "due_date": "2026-11-08", "amount": 300 }, { "due_date": "2026-12-08", "amount": 300 }], "notes": "Acordo em duas parcelas" }`,
        response: `201
{ "data": { "id": "cl...", "customer_id": "cl...", "created_at": "2026-11-08T14:00:00.000Z", "created_by": "Marcos", "total": 600, "notes": "Acordo em duas parcelas", "installments": [{ "entry_id": "cl...", "number": 1, "due_date": "2026-11-08T00:00:00.000Z", "amount": 300, "paid": 0, "open": 300, "status": "em_dia" }, { "entry_id": "cl...", "number": 2, "due_date": "2026-12-08T00:00:00.000Z", "amount": 300, "paid": 0, "open": 300, "status": "em_dia" }], "origins": [{ "entry_id": "cl...", "sale_id": "cl...", "sold_at": "2026-10-27T15:00:00.000Z", "amount": 600 }], "origins_kept": true, "open_total": 600, "status": "ativo", "undone_at": null, "undone_reason": null, "can_undo": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/customers/:id/agreements/:agreementId/undo",
        auth: "Sessão · emporio:write · só o Financeiro e o Dono (ação `acordo`; os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Desfaz um acordo de fiado sem movimento (Q275): as parcelas ficam canceladas e as contas de origem voltam a pendentes, com o mesmo vencimento e o que já tinham recebido. `reason` é obrigatório (até 500 caracteres; vazio: 422 `reason`). Acordo inexistente, de outra conta ou de outro cliente que não o da URL: 404 `NOT_FOUND`. Já desfeito: 409 `ACORDO_DESFEITO`. Com parcela paga (mesmo em parte), abatida por devolução ou parcela extra de cheque devolvido: 409 `ACORDO_COM_MOVIMENTO`, e nada muda. Entra no Histórico como `fiado.acordo.desfazer`. A resposta é a view do acordo desfeito: as parcelas canceladas aparecem como `desfeita`, `open_total` é 0 e `origins` continua listando as contas que tinham entrado (elas voltaram ao fiado em aberto; a lista fica guardada no acordo), com `origins_kept` verdadeiro.",
        request: `{ "reason": "Cliente pediu para refazer em mais parcelas" }`,
        response: `200
{ "data": { "id": "cl...", "customer_id": "cl...", "total": 600, "installments": [{ "entry_id": "cl...", "number": 1, "due_date": "2026-11-08T00:00:00.000Z", "amount": 300, "paid": 0, "open": 300, "status": "desfeita" }, { "entry_id": "cl...", "number": 2, "due_date": "2026-12-08T00:00:00.000Z", "amount": 300, "paid": 0, "open": 300, "status": "desfeita" }], "origins": [{ "entry_id": "cl...", "sale_id": "cl...", "sold_at": "2026-10-27T15:00:00.000Z", "amount": 600 }], "origins_kept": true, "open_total": 0, "status": "desfeito", "undone_at": "2026-11-09T14:00:00.000Z", "undone_reason": "Cliente pediu para refazer em mais parcelas", "can_undo": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/suppliers",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor e vendedor com a chave `lancar_compra` (os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado · e Fiscal e Administrativo",
        description: "Cadastra o fornecedor do Empório, na tabela própria (fora de Contatos). De fora (`kind` `externo`, o padrão): só `name` é obrigatório (422 `name` \"Informe o nome do fornecedor.\"); CPF e CNPJ, quando vêm, precisam ser válidos, e repetido entre os fornecedores da conta dá 409 `DUPLICATE_DOCUMENT`. De propriedade (`kind` `propriedade`): exige `property_id` (422 \"Escolha a propriedade.\"), o nome é o da propriedade (o do corpo é ignorado) e o resto do cadastro não vale. Propriedade de outra conta: 404 `property_id`; arquivada no Tibé: 422 `property_id`; que já é fornecedor: 409 `DUPLICATE_PROPERTY_SUPPLIER`. Grava `fornecedor.cadastrar` no Histórico.",
        request: `{ "name": "Casa Rural", "phone": "34 3333-0000" }`,
        response: `201
{ "data": { "id": "cl...", "kind": "externo", "property_id": null, "name": "Casa Rural", "document": null, "phone": "34 3333-0000", "archived": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/suppliers",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "A lista de fornecedores do Empório, por nome. Query: `q` (nome sem acento, CPF/CNPJ ou telefone, por pedaço; com só números, a busca começa em 3), `archived=1` (inclui os arquivados), `page` e `per_page` (padrão 50, máximo 100). `meta` traz `total`, `page`, `per_page` e `poucos_digitos` (verdadeiro quando `q` tem só 1 ou 2 números: `data` vem vazio).",
        response: `200
{ "data": [{ "id": "cl...", "kind": "externo", "name": "Casa Rural", "document": null, "phone": null, "archived": false }], "meta": { "total": 1, "page": 1, "per_page": 50, "poucos_digitos": false } }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/suppliers/search",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "A busca de fornecedor da Compra. Query: `q` (nome sem acento, ou pedaço do CPF/CNPJ ou do telefone sem DDD e sem DDI; só números começam a buscar com 3, e com 1 ou 2 `data` vem vazio e `meta.poucos_digitos` é verdadeiro), `id` (ignora `q` e devolve 0 ou 1 fornecedor ativo), `page` e `per_page` (padrão 20, máximo 50; valor inválido vira o padrão; `page` vai de 1 a 10000, fora disso vira 1). Só fornecedores ativos, por nome. Cada item traz `id`, `kind`, `property_id`, `name`, `person_kind`, `document`, `phone` e `ultima_compra`: a compra não cancelada mais recente do fornecedor nas lojas que o usuário enxerga (`em` é a data da compra; `valor` é a soma dos itens mais o frete), ou `null` sem compra. `meta`: `total`, `page`, `per_page`, `poucos_digitos`.",
        response: `200
{ "data": [{ "id": "cl...", "kind": "externo", "property_id": null, "name": "Agropecuária Central", "person_kind": "pj", "document": "11222333000181", "phone": "(34) 3222-0000", "ultima_compra": { "em": "2026-11-06T14:00:00.000Z", "valor": 220 } }], "meta": { "total": 1, "page": 1, "per_page": 20, "poucos_digitos": false } }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/suppliers/property-options",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "As propriedades ativas que ainda não são fornecedor (o seletor do cadastro de fornecedor de propriedade). A arquivada no Tibé e a que já é fornecedor não entram.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Fazenda Boa Vista" }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/suppliers/:id",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "O cadastro do fornecedor do Empório. Inexistente ou de outra conta: 404 \"Fornecedor não encontrado.\".",
        response: `200
{ "data": { "id": "cl...", "kind": "externo", "property_id": null, "name": "Casa Rural", "person_kind": null, "document": null, "phone": null, "notes": null, "archived": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/suppliers/:id",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor e vendedor com a chave `lancar_compra` · perfil emporio · recurso `emporio` liberado · e Fiscal e Administrativo",
        description: "Edita o fornecedor. Chave ausente mantém; `null` limpa; o resultado é conferido como no POST. O de propriedade só muda `notes` (o resto é ignorado). Arquivado: 422 \"Esse fornecedor está arquivado: desarquive em Fornecedores antes de editar.\"; inexistente ou de outra conta: 404. Grava `fornecedor.editar` no Histórico.",
        request: `{ "phone": "34 3333-0000" }`,
        response: `200
{ "data": { "id": "cl...", "kind": "externo", "name": "Casa Rural", "phone": "34 3333-0000", "archived": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/suppliers/:id/archive",
        auth: "Sessão · emporio:write · dono, gerente geral e gestor da loja (vendedor e caixa: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Arquiva (`{ \"archived\": true }`, o padrão) ou desarquiva o fornecedor. O arquivado sai das listas e das escolhas (compra com ele: 422 `supplier_id`), mas as compras antigas continuam com o nome. Grava `fornecedor.arquivar` ou `fornecedor.desarquivar` no Histórico.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "name": "Casa Rural", "archived": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/franchisees",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor, e vendedor ou administrativo com a chave `lancar_compra` (os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Cadastra o franqueado (Q300), da conta inteira. Obrigatórios só `name` (422 `name`) e `phone` (422 `phone`); `document` e `notes` opcionais. `balance` é o crédito a pagar ao franqueado, sempre calculado: créditos das vendas não canceladas menos os pagamentos não cancelados (pode ficar negativo). Grava `franqueado.cadastrar` no Histórico.",
        request: `{ "name": "João da Franquia", "phone": "(38) 99999-0000" }`,
        response: `201
{ "data": { "id": "cl...", "name": "João da Franquia", "phone": "(38) 99999-0000", "document": null, "notes": null, "archived_at": null, "balance": 0 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/franchisees",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "A lista de franqueados por nome, cada um com o `balance` calculado. Query: `q` (nome, telefone ou documento) e `include_archived=1` (inclui os arquivados).",
        response: `200
{ "data": [{ "id": "cl...", "name": "João da Franquia", "phone": "(38) 99999-0000", "document": null, "notes": null, "archived_at": null, "balance": 10 }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/franchisees/:id",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "O franqueado com o extrato (Q304): `statement` por data, com `kind` `credito` (uma venda não cancelada com crédito: `sale_id`, `sale_number`), `pagamento` (`payment_id`, `paid_from` com a loja ou a conta de onde saiu, `notes`) ou `devolucao` (o crédito que voltou ao cliente numa devolução da venda, Q379: `sale_id`, `sale_number`). O `amount` é sempre positivo e o `kind` diz o efeito: `credito` soma ao saldo, `pagamento` e `devolucao` subtraem. `balance` = créditos menos pagamentos menos devoluções. Outra conta ou inexistente: 404.",
        response: `200
{ "data": { "id": "cl...", "name": "João da Franquia", "phone": "(38) 99999-0000", "document": null, "notes": null, "archived_at": null, "balance": 6, "statement": [{ "kind": "credito", "date": "2026-11-11T14:00:00.000Z", "amount": 10, "sale_id": "cl...", "sale_number": 12, "payment_id": null, "paid_from": null, "notes": null }, { "kind": "pagamento", "date": "2026-11-12T10:00:00.000Z", "amount": 4, "sale_id": null, "sale_number": null, "payment_id": "cl...", "paid_from": { "establishment_id": "cl...", "establishment_name": "AGROMAX", "bank_account_id": null, "bank_account_name": null }, "notes": null }] }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/franchisees/:id",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor, e vendedor ou administrativo com a chave `lancar_compra` (os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Edita os campos enviados (`null` limpa `document` e `notes`; `name` e `phone` não podem ficar vazios: 422 no campo). Grava `franqueado.editar` no Histórico.",
        request: `{ "phone": "(38) 98888-0000" }`,
        response: `200
{ "data": { "id": "cl...", "name": "João da Franquia", "phone": "(38) 98888-0000", "document": null, "notes": null, "archived_at": null, "balance": 6 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/franchisees/:id/archive",
        auth: "Sessão · emporio:write · dono, gerente geral e gestor da loja (vendedor e caixa: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Arquiva (corpo vazio ou `{ \"archived\": true }`) ou desarquiva (`{ \"archived\": false }`) o franqueado. O arquivado não pode ser escolhido em venda ou orçamento novo (422 `FRANCHISEE_ARCHIVED` no campo `franchisee_id`), mas segue recebendo pagamento do saldo. Grava `franqueado.arquivar` ou `franqueado.desarquivar` no Histórico.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "name": "João da Franquia", "archived_at": "2026-11-11T15:00:00.000Z", "balance": 0 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/franchisees/:id/payments",
        auth: "Sessão · emporio:write · quem mexe no dinheiro da loja (papel `dinheiro`; os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Paga o crédito do franqueado (Q304), todo ou em parte. `amount` maior que zero e no máximo o saldo (422 `AMOUNT_ABOVE_BALANCE` no campo `amount`). `paid_from` exige exatamente um: a gaveta da loja (`establishment_id`, mais `cash_register_id` quando há mais de um caixa aberto) ou uma conta (`bank_account_id`). Gaveta sem saldo: 409 `INSUFFICIENT_CASH` no campo `paid_from`. Conta bancária sem saldo: 409 `SALDO_NEGATIVO_CONFIRMAR` no campo `paid_from`, com `error.details` `{ saldo_atual, saldo_resultante }`, sem gravar nada; reenvie com `confirmar_saldo_negativo: true` (opcional, boolean) para a conta ficar negativa (Q402). Cria o pagamento e a saída de caixa (origem `pagamento_franqueado`), sem lançamento financeiro: o crédito é repasse (o cliente o pagou junto, Q504), fora do Resultado e da DRE, e o pagamento só quita o extrato do franqueado; na venda feita em 15/12/2026, em que a loja pagou o crédito, ele é despesa de comissão na data da venda (Q494). No regime de caixa da DRE, a saída entra em `outras`. `operation_key` repetida devolve o mesmo pagamento. `paid_at` opcional (padrão agora; data depois de hoje: 422 `paid_at`, \"A data não pode ser futura.\"). Grava `franqueado.pagar` no Histórico. Q589: com `paid_at` num dia passado, a gaveta confere também o saldo no fim de cada dia, daquele até hoje, e o 409 `INSUFFICIENT_CASH` diz o dia (\"Em 20/12 havia R$ X ...\").",
        request: `{ "operation_key": "f0c1...", "amount": 4, "paid_from": { "establishment_id": "cl..." } }`,
        response: `201
{ "data": { "payment": { "id": "cl...", "amount": 4, "paid_at": "2026-11-12T10:00:00.000Z" }, "franchisee": { "id": "cl...", "name": "João da Franquia", "balance": 6 } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sellers",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor, e vendedor ou administrativo com a chave `lancar_compra` (os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Cadastra o vendedor (Q491), da conta inteira. Só `name` é obrigatório (422 `name`); `phone`, `document`, `notes`, `commission_pct` e `user_id` são opcionais. `commission_pct` vai de 0 a 100, com no máximo 2 casas (fora disso: 422 `VALIDATION_ERROR` no campo `commission_pct`); sem ele a comissão é zero. `user_id` liga o vendedor a um usuário do sistema: usuário de outra conta, inexistente ou desativado dá 422 `INVALID_USER`, e usuário que já é o vendedor de outro cadastro dá 409 `SELLER_USER_TAKEN` (os dois no campo `user_id`). `balance` é a comissão a pagar, sempre calculada: comissão das vendas não canceladas, menos a das devoluções, menos os pagamentos não cancelados. Grava `vendedor.cadastrar` no Histórico. `commission_visible` é verdadeiro para Dono, Gerente geral, Gestor e Financeiro; para os outros vem falso, com `commission_pct` e `balance` nulos. Mandar `commission_pct` sem ser Dono, Gerente geral, Gestor ou Financeiro: 403 `FORBIDDEN` no campo `commission_pct`, e nada é gravado.",
        request: `{ "name": "Maria", "commission_pct": 2.5, "user_id": "cl..." }`,
        response: `201
{ "data": { "id": "cl...", "name": "Maria", "phone": null, "document": null, "notes": null, "commission_pct": 2.5, "user_id": "cl...", "user_name": "Maria Silva", "archived_at": null, "balance": 0 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/sellers",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "A lista de vendedores por nome, cada um com o `balance` calculado. Query: `q` (nome, telefone ou documento) e `include_archived=1` (inclui os arquivados). `commission_visible` é verdadeiro para Dono, Gerente geral, Gestor e Financeiro; para os outros vem falso, com `commission_pct` e `balance` nulos.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Maria", "phone": null, "document": null, "notes": null, "commission_pct": 2.5, "user_id": null, "user_name": null, "archived_at": null, "balance": 5 }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/sellers/:id",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "O vendedor com o extrato (Q494): `statement` por data, com `kind` `comissao` (uma venda não cancelada com comissão: `sale_id`, `sale_number`), `devolucao` (a comissão que voltou numa devolução da venda), `pagamento` (`payment_id`, `paid_from` com a loja ou a conta de onde saiu, `notes`) ou `pagamento_cancelado` (o mesmo `payment_id`, na data do cancelamento, com o motivo em `notes`). O `amount` é sempre positivo e o `kind` diz o efeito: `comissao` e `pagamento_cancelado` somam ao saldo, `devolucao` e `pagamento` subtraem. Outra conta ou inexistente: 404. `commission_visible` é verdadeiro para Dono, Gerente geral, Gestor e Financeiro; para os outros vem falso, com `commission_pct` e `balance` nulos e `statement` vazio.",
        response: `200
{ "data": { "id": "cl...", "name": "Maria", "commission_pct": 2.5, "balance": 2, "statement": [{ "kind": "comissao", "date": "2026-12-14T14:00:00.000Z", "amount": 5, "sale_id": "cl...", "sale_number": 12, "payment_id": null, "paid_from": null, "notes": null }, { "kind": "pagamento", "date": "2026-12-14T16:00:00.000Z", "amount": 3, "sale_id": null, "sale_number": null, "payment_id": "cl...", "paid_from": { "establishment_id": "cl...", "establishment_name": "AGROMAX", "bank_account_id": null, "bank_account_name": null }, "notes": null }] }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/sellers/:id",
        auth: "Sessão · emporio:write · dono, gerente geral, gestor, e vendedor ou administrativo com a chave `lancar_compra` (os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Edita os campos enviados (`null` limpa tudo o que é opcional, inclusive `commission_pct` e `user_id`; `name` não pode ficar vazio: 422 no campo). As mesmas recusas do cadastro valem para `commission_pct` e `user_id`. Mudar o percentual não mexe nas vendas antigas: a comissão já está gravada nelas. Grava `vendedor.editar` no Histórico. `commission_visible` é verdadeiro para Dono, Gerente geral, Gestor e Financeiro; para os outros vem falso, com `commission_pct` e `balance` nulos. Mandar `commission_pct` sem ser Dono, Gerente geral, Gestor ou Financeiro: 403 `FORBIDDEN` no campo `commission_pct`, e nada é gravado.",
        request: `{ "commission_pct": 3 }`,
        response: `200
{ "data": { "id": "cl...", "name": "Maria", "commission_pct": 3, "balance": 5 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sellers/:id/archive",
        auth: "Sessão · emporio:write · dono, gerente geral e gestor da loja (vendedor e caixa: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Arquiva (corpo vazio ou `{ \"archived\": true }`) ou desarquiva (`{ \"archived\": false }`) o vendedor. O arquivado deixa de ser escolhido em venda ou orçamento novo, mas as vendas continuam com ele e ele segue recebendo o saldo. Grava `vendedor.arquivar` ou `vendedor.desarquivar` no Histórico.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "name": "Maria", "archived_at": "2026-12-14T15:00:00.000Z", "balance": 0 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sellers/:id/payments",
        auth: "Sessão · emporio:write · quem mexe no dinheiro da loja (papel `dinheiro`; os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Paga a comissão do vendedor (Q494), toda ou em parte. `amount` maior que zero e no máximo o saldo (422 `AMOUNT_ABOVE_BALANCE` no campo `amount`). `paid_from` exige exatamente um: a gaveta da loja (`establishment_id`, mais `cash_register_id` quando há mais de um caixa aberto) ou uma conta (`bank_account_id`). Gaveta sem saldo: 409 `INSUFFICIENT_CASH` no campo `paid_from`. Conta bancária sem saldo: 409 `SALDO_NEGATIVO_CONFIRMAR` no campo `paid_from`, com `error.details` `{ saldo_atual, saldo_resultante }`, sem gravar nada; reenvie com `confirmar_saldo_negativo: true` (Q402). Mês fechado da empresa do lugar de onde sai: 409 `PERIODO_FECHADO` no campo `paid_at`. Cria o pagamento e a saída de caixa (origem `pagamento_comissao`), sem lançamento financeiro e sem conta a pagar (Q494). `operation_key` repetida devolve o mesmo pagamento. `paid_at` opcional (padrão agora; depois de hoje: 422 `paid_at`). Grava `vendedor.pagar` no Histórico. Q589: com `paid_at` num dia passado, a gaveta confere também o saldo no fim de cada dia, daquele até hoje, e o 409 `INSUFFICIENT_CASH` diz o dia (\"Em 20/12 havia R$ X ...\").",
        request: `{ "operation_key": "f0c1...", "amount": 3, "paid_from": { "establishment_id": "cl..." } }`,
        response: `201
{ "data": { "payment": { "id": "cl...", "amount": 3, "paid_at": "2026-12-14T16:00:00.000Z", "canceled_at": null }, "seller": { "id": "cl...", "name": "Maria", "balance": 2 } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sellers/:id/payments/:paymentId/cancel",
        auth: "Sessão · emporio:write · quem mexe no dinheiro da loja (papel `dinheiro`; os outros: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Cancela o pagamento da comissão, com corpo opcional `{ \"reason\": \"...\" }`. Nada é apagado: o pagamento ganha `canceled_at`, `canceled_by_user_id` e `cancel_reason`, e o saldo volta a ser calculado sem ele. Cria a entrada de caixa que desfaz a saída original (`reverses_movement_id`), na mesma conta ou no mesmo caixa; se o turno do pagamento fechou, cai no turno aberto do mesmo caixa, e sem turno aberto recusa com 409 `CASH_SESSION_CLOSED`. Já cancelado: 409 `PAYMENT_ALREADY_CANCELED`. Pagamento de outro vendedor ou inexistente: 404. Mês de hoje fechado para a empresa do lugar: 409 `PERIODO_FECHADO` no campo `canceled_at`. Grava `vendedor.cancelar_pagamento` no Histórico.",
        request: `{ "reason": "valor errado" }`,
        response: `200
{ "data": { "payment": { "id": "cl...", "amount": 3, "canceled_at": "2026-12-14T17:00:00.000Z", "cancel_reason": "valor errado" }, "seller": { "id": "cl...", "name": "Maria", "balance": 5 } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/history",
        auth: "Sessão · emporio:read · dono, gerente geral e gestor (vendedor e quem não tem função: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "O Histórico do Empório (Q134): toda escrita do Empório e da Equipe, do mais novo para o mais antigo, só de acréscimo. Dono e gerente geral veem tudo; o gestor, só as linhas das lojas dele (as sem loja ficam de fora). Filtros em query: `user_id`, `establishment_id`, `de` e `ate` (data e hora ISO, ou AAAA-MM-DD para o dia inteiro em Brasília), `action` (chave do catálogo, como `venda.criar`; desconhecida: 422 no campo), `cursor` e `limite` (padrão 50, máximo 200; mais que isso vira 200). Filtro inválido: 422 `VALIDATION_ERROR` no campo. Cada linha traz `action_label` (rótulo em português), `summary` (a frase), `changes` (`[{ campo, antes, depois }]` nas edições, senão nulo) e `link` (caminho do painel quando há tela para o alvo). `next_cursor` vem nulo na última página.",
        response: `200
{ "data": { "items": [{ "id": "cl...", "created_at": "2026-10-30T12:00:00.000Z", "user_id": "cl...", "user_name": "Ana", "establishment_id": "cl...", "establishment_name": "Loja Centro", "action": "preco.definir", "action_label": "Mudou um preço", "target_type": "produto", "target_id": "cl...", "summary": "Mudou o preço da Saca 10 kg na Loja Centro para R$ 12,00", "changes": [{ "campo": "Preço", "antes": "R$ 10,00", "depois": "R$ 12,00" }], "link": "/emporio/produtos/cl..." }], "next_cursor": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/production",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Lista as produções das lojas visíveis ao usuário, da mais recente. Filtros: `establishment_id` (loja fora do vínculo: 404), `emporio_product_id`, `status` (`ativa`, `cancelada`). Paginação (desde 18/11/2026): `page` (padrão 1; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`, pela data de criação; outro valor: 422 em `order`). Sem `page` nem `per_page`, o `limit` antigo (máximo 500) continua valendo como tamanho da primeira página. O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. Cada produção traz a cópia da composição usada, com a quantidade baixada de cada componente.",
        response: `200
{ "data": [{ "id": "cl...", "establishment_id": "cl...", "establishment_name": "Loja Centro", "product_name": "Ração", "produced_qty": 400, "unit_cost": 1.29, "estimated": false, "composition_snapshot": { "reference_qty": 100, "yield_pct": null, "items": [{ "name": "Milho", "quantity": 65, "consumed_qty": 260 }] }, "sealed": [], "status": "ativa" }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/production",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR · o Administrativo só com a chave Registrar produção",
        description: "Registra o produto feito na loja. `operation_key` é obrigatória e única na conta: repetir a chave devolve a produção gravada com 200 (primeira vez: 201). Baixa cada componente: `quantity × produced_qty ÷ reference_qty ÷ (yield_pct/100)`, em 3 casas (composição 65/29/6 para 100 kg, produzir 400 kg: baixa 260, 116 e 24). Numa transação grava um `producao_consumo` por componente, pelo custo médio dele na loja, e um `producao_entrada` do produto, com `unit_cost` = custo consumido ÷ `produced_qty`. `sealed` (só em produto que separa lacrado de avulso) entra lacrado e o resto avulso; lacrado acima do produzido: 422 `sealed`. Sem composição: 422 `COMPOSITION_REQUIRED`. Fracionado em `unidade`: 422 `produced_qty`. Componente sem saldo na loja (o avulso, se ele separa lacrado): 409 `INSUFFICIENT_STOCK` em `components`, dizendo qual falta, salvo estoque negativo liberado. Loja fora do vínculo: 404. Desde 13/11/2026, `base_unit` opcional (a unidade do produto produzido): se a unidade dele ou de um componente mudou, 409 `UNIT_CHANGED`. Produto que é máquina usada: 409 `USE_MACHINE_PAGE` (mexa nele pela ficha). Material de uso e consumo não entra na produção, nem como produto nem como componente: 422 `PRODUTO_DE_USO_E_CONSUMO`, sem campo.",
        request: `{ "operation_key": "k-123", "establishment_id": "cl...", "emporio_product_id": "cl...", "produced_qty": 400, "sealed": [{ "presentation_id": "cl...", "packages": 10 }] }`,
        response: `201
{ "data": { "id": "cl...", "produced_qty": 400, "unit_cost": 1.29, "estimated": false, "sealed": [{ "presentation_id": "cl...", "name": "Saco 25 kg", "packages": 10 }], "status": "ativa" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/production/:id/cancel",
        auth: "Sessão · emporio:write · OWNER e ADMIN",
        description: "Cancela a produção: marca `canceled_at` em todas as movimentações dela (os componentes voltam e o produto sai), sem apagar nada. `reason` obrigatório (422 `reason`). Já cancelada: 409 `ALREADY_CANCELED`. Saldo do produto ficaria negativo: 409 `INSUFFICIENT_STOCK`, salvo estoque negativo liberado. OPERADOR: 403. Loja fora do vínculo: 404.",
        request: `{ "reason": "Lançada em duplicidade" }`,
        response: `200
{ "data": { "id": "cl...", "status": "cancelada", "canceled_reason": "Lançada em duplicidade" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/transfers",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Lista as transferências em que a origem OU o destino é visível ao usuário, da mais recente. Filtros: `establishment_id` (origem ou destino; loja fora do vínculo: 404) e `status` (`em_transito`, `aguardando_gestor`, `recebida`, `cancelada`). Paginação (desde 18/11/2026): `page` (padrão 1; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`, pela data do envio; outro valor: 422 em `order`). Sem `page` nem `per_page`, o `limit` antigo (máximo 500) continua valendo como tamanho da primeira página. O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. Cada transferência traz `resolution`, `resolution_reason`, `resolved_at`, `resolved_by_user_id` e os itens com `sent_qty`, `received_qty`, `loss_reason` e `unit_cost`.",
        response: `200
{ "data": [{ "id": "cl...", "origin_name": "Central", "destination_name": "Loja Centro", "status": "em_transito", "items": [{ "id": "cl...", "package_state": "lacrado", "sent_qty": 50, "received_qty": null, "unit_cost": 5.5 }] }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/transfers",
        auth: "Sessão · emporio:write · Gestor da origem, Gerente geral ou Dono (senão 403 `FORBIDDEN`; origem fora do alcance: 404)",
        description: "Envia a transferência. `operation_key` é obrigatória e única na conta: repetir a chave devolve a gravada com 200 (primeira vez: 201). Item lacrado leva `presentation_id` e `packages`; avulso leva `quantity` na unidade-base; produto sem separação leva só `quantity`. Grava uma saída por item na origem pelo custo médio dela, e o saldo da origem cai na hora. Origem igual ao destino: 422 `destination_establishment_id`. Saldo insuficiente na origem (por estado), salvo estoque negativo liberado: 409 `INSUFFICIENT_STOCK` em `items`. Nunca gera lançamento financeiro. Desde 13/11/2026, cada item aceita `base_unit` opcional (a unidade em que a tela montou aquele produto): se a unidade do produto mudou, 409 `UNIT_CHANGED` sem gravar nada. Máquina usada não se transfere: 409 `MACHINE_NO_TRANSFER` em `items`. Material de uso e consumo não é transferido entre lojas: 422 `PRODUTO_DE_USO_E_CONSUMO` em `items`.",
        request: `{ "operation_key": "k-123", "origin_establishment_id": "cl...", "destination_establishment_id": "cl...", "items": [{ "emporio_product_id": "cl...", "presentation_id": "cl...", "packages": 5 }, { "emporio_product_id": "cl...", "quantity": 3 }] }`,
        response: `201
{ "data": { "id": "cl...", "status": "em_transito", "items": [{ "sent_qty": 50, "unit_cost": 5.5 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/transfers/:id",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Uma transferência com os itens. Origem e destino fora do vínculo do usuário: 404.",
        response: `200
{ "data": { "id": "cl...", "status": "em_transito", "sent_at": "2026-10-28T09:00:00.000Z", "items": [] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/transfers/:id/receive",
        auth: "Sessão · emporio:write · qualquer pessoa com o destino no alcance (senão 404)",
        description: "Recebe a transferência: `items` cobre todos os itens, cada um com `item_id` e `received_qty` (`loss_reason` é opcional). Igual ao enviado: `recebida`, com uma entrada por item no destino e o custo da origem. Mais do que o enviado: 422 `items`. Menos: quem resolve (Gestor do destino, Gerente geral, Dono) manda `resolution` (`perda_no_caminho` ou `nao_enviada`) e `reason`, e resolve na hora (sem eles: 422 em `resolution` ou `reason`); quem não resolve deixa a transferência em `aguardando_gestor`, guarda o `received_qty` e NÃO entra nada no destino (200 com o status novo). Fora de trânsito: 409 `TRANSFER_NOT_IN_TRANSIT`.",
        request: `{ "items": [{ "item_id": "cl...", "received_qty": 48 }], "resolution": "perda_no_caminho", "reason": "Caixa amassada no caminho" }`,
        response: `200
{ "data": { "id": "cl...", "status": "recebida", "resolution": "perda_no_caminho", "items": [{ "sent_qty": 50, "received_qty": 48, "loss_reason": "outro" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/transfers/:id/resolve",
        auth: "Sessão · emporio:write · Gestor do destino, Gerente geral ou Dono (senão 403 `FORBIDDEN`)",
        description: "Resolve a diferença de uma transferência `aguardando_gestor`. `operation_key`, `resolution` (`perda_no_caminho`: o que chegou entra no destino e a diferença é perda da origem; `nao_enviada`: o que chegou entra no destino e a diferença volta ao saldo da origem, como estorno ligado à transferência) e `reason` são obrigatórios (422 no campo). Grava `resolution`, `resolution_reason`, `resolved_at` e `resolved_by_user_id`, e o status vira `recebida`. Repetir a mesma resolução pela mesma pessoa devolve a gravada. Fora de `aguardando_gestor`: 409 `TRANSFER_NOT_AWAITING`.",
        request: `{ "operation_key": "k-456", "resolution": "nao_enviada", "reason": "Contei errado na saída" }`,
        response: `200
{ "data": { "id": "cl...", "status": "recebida", "resolution": "nao_enviada", "resolution_reason": "Contei errado na saída", "replayed": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/transfers/:id/cancel",
        auth: "Sessão · emporio:write · quem enviou, Gestor da origem, Gerente geral ou Dono (senão 403 `FORBIDDEN`)",
        description: "Cancela a transferência em trânsito com `reason` obrigatório (422 `reason`): marca as saídas como canceladas e a origem recupera o saldo. Nada é apagado. Fora de trânsito: 409 `TRANSFER_NOT_IN_TRANSIT`.",
        request: `{ "reason": "Enviado para a loja errada" }`,
        response: `200
{ "data": { "id": "cl...", "status": "cancelada", "canceled_reason": "Enviado para a loja errada" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/sales",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Lista as vendas das lojas visíveis ao usuário, da mais recente. Filtros: `establishment_id` (fora do vínculo: 404), `customer_id` (antes `contact_id`), `status` (`concluida`, `cancelada`), `origin` (`balcao`, `ecommerce`; outro valor: 422 `origin`), `de`, `ate`, `limit`. `de` e `ate` filtram pela data da venda (`sold_at`), as duas pontas inclusivas; em AAAA-MM-DD valem o dia inteiro em Brasília (instante ISO completo vale como veio); data inválida: 422 em `de` ou `ate`; `ate` antes de `de`: 422 `ate`. Paginação (desde 18/11/2026): `page` (padrão 1; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`, pela data da venda; outro valor: 422 em `order`). Sem `page` nem `per_page`, o `limit` antigo (máximo 500) continua valendo como tamanho da primeira página. O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. Cada venda traz `customer_id` e `customer_name` (o cliente do Empório, antes `contact_id` e `contact_name`), itens (com `returnable_qty`), pagamentos, devoluções, `paid_amount` e `open_amount` do lançamento, e `freight_amount`, `total_amount` (`net_amount` mais o frete, mais o crédito do franqueado quando `franchisee_credit_charged`), `origin`, `replaces` e `replaced_by` (`{ id, number }` ou nulo), e o peso (Q291, calculado, nunca gravado): `weight_kg` por item e `total_weight_kg` e `items_without_weight` na venda (litro e produto sem conteúdo em quilograma ficam sem peso; sem nenhum item com peso, o total é nulo). Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro.",
        response: `200
{ "data": [{ "id": "cl...", "establishment_name": "Loja Centro", "net_amount": 200, "freight_amount": 0, "total_amount": 200, "origin": "balcao", "replaces": null, "replaced_by": null, "discount_amount": 0, "status": "concluida", "paid_amount": 120, "open_amount": 80, "items": [], "payments": [], "returns": [] }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sales",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR com a loja no vínculo (desconto acima do limite: o gestor da loja, ou com `discount_authorization` do PIN do gestor) · o Administrativo vende em todas as lojas",
        description: "Registra a venda numa transação. `seller_id` (opcional, desde a Onda C) é o vendedor do cadastro de vendedores (`/emporio/sellers`): ausente, vale o vendedor ligado a quem registra, se houver (e se a venda não tem franqueado); `null` é sem vendedor, também para o Caixa (não há mais `SELLER_REQUIRED`). Vendedor inexistente, arquivado ou de outra conta: 422 `INVALID_SELLER` em `seller_id`. Vendedor e franqueado nunca juntos: os dois no corpo dão 422 `SELLER_AND_FRANCHISEE` em `seller_id` (\"Escolha o vendedor ou o franqueado, não os dois.\"). `seller_user_id` deixou de ser aceito no corpo. A comissão (Q493) é `seller_commission_pct` do vendedor de hoje sobre `net_amount` (os itens com todos os descontos, sem o frete), gravada na venda em `seller_commission_pct` e `seller_commission`: mudar o cadastro depois não mexe na venda antiga. A venda devolve `seller_id`, `seller_name`, `seller_user_id` (o usuário do vendedor, se for de alguém), `seller_commission_pct`, `seller_commission`, `sold_by_user_id` e `sold_by_name`. `operation_key` obrigatória e única na conta: repetir devolve a venda gravada com 200 (primeira vez: 201). Preço e desconto (desde 16/11/2026, Q327 a Q334): o preço vem do cadastro da apresentação na loja. `unit_price` é opcional e abaixo do cadastrado é desconto (com limite e autorização); acima é acréscimo (Q520 a Q523): vale como preço da linha, sem desconto e sem autorização, e não compensa o desconto de outra linha. Orçamento com acréscimo fatura pelo preço orçado dentro da validade (Q524). `unit_price` e `discount_pct` no mesmo item: 422 `items`. Apresentação sem preço cadastrado na loja: 422 `items` (Q328; sem preço nunca é R$ 0, e `unit_price` não o substitui). Desconto por item: `discount_pct` (0 a 100, sobre o preço do cadastro). Desconto no total: `order_discount_amount` (R$, de 0 até o valor dos itens, rateado nos itens pelo valor; negativo: 422 `order_discount_amount`; acima dos itens: 422 `order_discount_amount`); ausente no faturamento de orçamento dentro da validade, herda o do orçamento. O limite da loja (`max_discount_pct`, vazio = 0%) vale sobre o desconto somado, medido contra a referência (`suggested_price`). Acima do limite passa: o gestor da loja logado (Dono, Gerente geral e Gestor da loja; grava quem autorizou), o orçamento que já tinha autorização, ou o corpo com `discount_authorization` (o token de `POST /api/v1/emporio/discount-authorizations`, válido para esta loja, para quem pede e até aquele %, e só enquanto o autorizador ainda manda na loja). Sem nenhum deles: 403 `DISCOUNT_ABOVE_LIMIT` em `items`; autorização que não vale (vencida, de outra loja, de outro vendedor, abaixo do % pedido, adulterada): 403 `DISCOUNT_AUTHORIZATION_INVALID` em `discount_authorization`. Brinde (Q334): preço de cadastro R$ 0,00 vale (nulo é \"sem preço\", R$ 0,00 é brinde); se o `net_amount` da venda fica zero: 422 `items`, \"Um brinde acompanha uma venda\". A venda traz `order_discount_amount` e `discount_authorized_by_user_id` (quem autorizou acima do limite, ou nulo). Venda a granel baixa do avulso e, se faltar, abre embalagens lacradas da menor para a maior (`abertura_lacrado` mais `abertura_avulso`). Apresentação fechada sem embalagem lacrada suficiente: 409 `INSUFFICIENT_STOCK` em `items`, sempre; a granel, salvo estoque negativo liberado. `payments`: dinheiro, PIX, fiado, `debito`, `credito_vista`, `credito_parcelado`, `cheque` e `boleto` (soma igual ao total, senão 422 `payments`). Cartão (Q254): cada pagamento leva `acquirer_id` (a adquirente) e `brand` (`visa_master`, `elo`, `hipercard`, `amex` ou `outra`; `qualquer` é recusado, 422 `payments`). A taxa vem da tabela de taxas da loja (`/card-fee-rates`): a linha vigente no dia de `sold_at`, adquirente e modalidade iguais, com a faixa que contém as parcelas; a bandeira exata vence `qualquer` e depois a faixa mais estreita. `fee_amount` é o percentual sobre o valor mais a taxa fixa da linha, uma vez por pagamento. Sem `acquirer_id`, vale a única adquirente com linha vigente na loja (mais de uma: 422 `acquirer_id`, \"Escolha a adquirente\"); sem `brand`, só vale linha `qualquer` (senão 422 `payments`, \"informe a bandeira\"); sem linha para a combinação, 422 `payments` dizendo qual falta cadastrar; adquirente arquivada não resolve. O pagamento grava `acquirer_id`, `brand`, `fee_pct`, `fee_fixed_amount`, `fee_amount` e `fee_rate_id` (a linha usada, que passa a ser imutável); cada parcela a receber grava `acquirer_id` e `brand`. O parcelado leva `installments` de 2 a 12; grava um pagamento do valor cheio sem movimento de caixa, a despesa \"Taxas de cartão\" e uma parcela a receber por vez (a 1ª em `sold_at` mais `days`, as outras a cada 30 dias), que entra no saldo da conta na data. Cheque (frente C, Q354): `check: { holder_name, number?, bank?, good_for?, agency?, account?, holder_document?, notes? }`; só `holder_name` é obrigatório (o titular, \"em nome de\", de 1 a 120 letras; vazio: 422 `payments`; o formulário o preenche com o nome do cliente e deixa editar). `number` (até 30 caracteres), `bank` (até 60) e `good_for` (AAAA-MM-DD, data válida) são opcionais, aparados, e vazio vira `null`; acima do tamanho ou data inválida: 422 `payments`. Entrega 3 (aditivo, Q413): `agency` (até 10), `account` (até 20), `holder_document` (CPF ou CNPJ do emitente, com ou sem máscara, grava só os dígitos, dígito verificador conferido) e `notes` (até 500) também são opcionais e aparados; tamanho acima do limite ou CPF/CNPJ inválido: 422 `payments`. Sem eles a venda grava e o cheque nasce \"A completar\"; com todos, nasce completo. A edição da venda (`/replace`) leva os mesmos campos, e a leitura da venda devolve os quatro em `payments[].check` (nulos quando faltam), para a edição reenviar sem perder dado. O cheque sem algum dos três nasce \"A completar\" (`incomplete: true`) e é completado depois em `PATCH /api/v1/emporio/checks/:id`; sem `good_for` ele não entra em vencido, hoje, a vencer nem na projeção. Fica na carteira até depositar e compensar. Boleto (Q278, gerado fora do Tibé e só registrado): `boleto: { due_on, number? }` com `due_on` (AAAA-MM-DD) obrigatório e não antes do dia da venda em Brasília (422 `payments`); o Consumidor final não pode (422 `customer_id`). Vale uma ou mais linhas na mesma venda. Grava um pagamento `boleto` no lançamento da venda e um boleto `aberto`; não mexe no caixa, o boleto é o próprio a receber (`GET /api/v1/emporio/boletos`). Cancelar a venda com boleto `pago`: 409 `SALE_HAS_PAID_BOLETO`; com boleto `aberto`, ele vira `cancelado`.`customer_id` (o cliente do Empório; antes `contact_id`) é obrigatório em toda venda (422 `customer_id`): quem não quer se identificar entra como o cliente fixo Consumidor final, que não toma fiado nem cheque (422 `customer_id`). O id de um contato da fazenda não serve (422 \"Escolha um cliente ativo.\"). Fiado exige cliente ativo e aparece uma vez; o cliente antigo só com nome toma fiado. O fiado sempre grava vencimento: o `due_date` informado, ou o sugerido pela regra do cliente (dias ou dia do mês) e, sem ela, pelo prazo padrão da conta. Cliente com fiado vencido há mais dias que o bloqueio da conta: 409 `FIADO_BLOQUEADO` em `payments`; fiado que passa do limite do cliente (ou da conta): 409 `LIMITE_EXCEDIDO` em `payments`, nomeando o que cabe. Os dois valem na conta inteira, em todas as lojas, e não gravam nada. Uma liberação do Gestor válida para o cliente nesta loja (`POST /api/v1/emporio/customers/:id/credit/releases`) dispensa as duas conferências e é consumida por esta venda; se outra venda a consumiu primeiro, 409 `FIADO_BLOQUEADO`. PIX vai para `bank_account_id` ou a conta PIX da loja; sem nenhuma, 422 `payments`. Gera um lançamento de receita Vendas do Empório: pago na hora se não houver fiado, senão pendente com o saldo do fiado. Toda venda cai num turno de caixa aberto, qualquer que seja o pagamento: `cash_register_id` (opcional) escolhe o caixa; sem ele vale o único aberto da loja, ou o que quem vende abriu. Nenhum aberto (ou o caixa pedido fechado): 409 `CASH_CLOSED` em `cash_register_id`; vários abertos e nenhum de quem vende: 422 `CASH_REGISTER_REQUIRED` em `cash_register_id`. O dinheiro entra no caixa do turno; o PIX vai à conta levando o turno. `quote_id` (opcional) fatura um orçamento: só na loja dele (outra loja: 422 `QUOTE_OTHER_STORE`; inexistente ou de outra conta: 404 `QUOTE_NOT_FOUND`; já faturado, inclusive por outro balcão ao mesmo tempo: 409 `QUOTE_ALREADY_INVOICED`, com o número da venda, tudo em `quote_id` e sem gravar nada). O vendedor da venda é o do orçamento, mesmo arquivado depois (o que vier em `seller_id` é ignorado); orçamento salvo sem vendedor usa o `seller_id` do corpo e, sem ele, sai sem vendedor, sem herdar o de quem fatura; se o corpo (ou o orçamento) traz franqueado, o franqueado vence e o vendedor sai, sem recusa. A venda fica com o cliente do orçamento: `customer_id` de outro cliente, 422 em `customer_id` (Q382). Nos itens cuja apresentação está no orçamento, com o orçamento válido hoje em Brasília (qualquer que seja o `sold_at` enviado, Q383): a referência do desconto (o `suggested_price` da venda) é o menor entre o preço de hoje e o sugerido quando se orçou (sem preço hoje, o sugerido do orçamento; sem ele, o orçado), e o preço que vale (o cobrado sem `unit_price`) é o menor entre o orçado e o de hoje. O desconto da venda (`discount_amount`) mede contra a referência, então o do orçamento aparece na venda, e o limite da loja vale sobre o desconto total. Acima do limite passa quem é gestor da loja, ou o orçamento que já tinha autorização (`discount_authorized_by_user_id` herda quem autorizou), desde que nenhuma linha do orçamento fique abaixo do preço que vale e nenhuma de fora abaixo do preço da loja; senão, 403 `DISCOUNT_ABOVE_LIMIT`. Vencido, e no item fora do orçamento, a regra normal. A venda devolve `quote: { id, numero }` (nulo sem orçamento). Cancelar a venda devolve o orçamento a aberto, e a venda cancelada continua com o `quote`. Pedido para entrega (opcional): os mesmos campos e as mesmas recusas do POST de orçamento (`for_delivery`, `delivery_address_kind` e, só no `outro`, `delivery_zip`, `delivery_street`, `delivery_number`, `delivery_complement`, `delivery_district`, `delivery_city` e `delivery_state`; o Consumidor final marcado: 422 `customer_id`; PF sem CPF ou cadastro incompleto: 422 `DELIVERY_CUSTOMER_INCOMPLETE` em `customer_id`), checados antes dos itens e sem gravar nada na recusa. Ao faturar (`quote_id`), `for_delivery` ausente ou nulo herda do orçamento a marca e a escolha: no `outro`, também o endereço do orçamento; no `principal` e no `cadastro_entrega`, o endereço é copiado de novo do cadastro do cliente DA VENDA, naquele momento (se o cadastro deixou de servir para entrega, a recusa sai e o orçamento continua aberto). `for_delivery` presente, inclusive `false`, vale o corpo. A venda (e a lista de vendas, e o GET de uma venda) traz `for_delivery`, `delivery_address_kind` e `delivery_address` (`zip`, `street`, `number`, `complement`, `district`, `city`, `state`; nulo na retirada). O resumo no Histórico termina com \", para entrega\". `freight_amount` (opcional, de 0 para cima; negativo: 422 `freight_amount`) é o frete cobrado do cliente: o faturamento segue sendo os itens (`net_amount`), mas o cliente paga `total_amount` (itens mais frete), a soma dos `payments` tem de fechar com ele (senão 422 `payments`) e a receita Vendas do Empório vale esse total. Com frete, nasce a conta a pagar \"Frete de entrega\" (pendente, vencendo em `sold_at`); cancelar a venda cancela a conta se ainda não foi paga (em aprovação: 409 `CONTA_EM_APROVACAO`), e a paga fica. `origin` (opcional, `balcao` por padrão, ou `ecommerce`; outro valor: 422 `origin`) diz de onde veio o pedido. Crédito do franqueado (Q301, Q302): `franchisee_id` e `franchisee_credit` opcionais, digitados; desde a Onda D (Q504) é cobrado A MAIS do cliente, fora do `net_amount` (o faturamento): os pagamentos fecham `net_amount + freight_amount + franchisee_credit`, que é o `total_amount` da resposta, e a receita lançada vale o mesmo. A venda grava `franchisee_credit_charged` (aditivo, também na visão da venda): `true` nas vendas novas, nas que nascem de orçamento e nas trocas (a regra acima); `false` só na venda feita em 15/12/2026, em que a loja pagou o crédito e o cliente pagou só `net_amount + freight_amount`, que segue sendo o `total_amount` dela. O crédito segue gravado na venda e no saldo do franqueado nas duas regras. Crédito maior que zero sem franqueado: 422 `franchisee_id`; franqueado arquivado: 422 `FRANCHISEE_ARCHIVED`; de outra conta: 404 `franchisee_id`; crédito negativo: 422 `franchisee_credit`. Faturando orçamento sem mandar os dois, valem os do orçamento; sem `freight_amount` no corpo, vale também o frete do orçamento (Q326). O impresso para o cliente nunca mostra o crédito: com `franchisee_credit_charged` verdadeiro ele sai rateado nos itens (os itens somam o total); nas vendas antigas da Q490 sai com os preços dos itens e o total é itens mais frete. Máquina usada: 422 `MACHINE_QUANTITY`, 409 `MACHINE_OTHER_STORE`, 409 `MACHINE_SOLD`, 409 `MACHINE_NO_ENTRY` e 409 `MACHINE_NOT_AVAILABLE`, todas em `items`. Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro. Só produto do tipo `venda` se vende: matéria-prima e material de uso e consumo são recusados com 422 `items`.",
        request: `{ "operation_key": "k-123", "establishment_id": "cl...", "cash_register_id": "cl...", "seller_id": "cl...", "quote_id": null, "freight_amount": 0, "origin": "balcao", "customer_id": "cl...", "items": [{ "emporio_product_id": "cl...", "presentation_id": "cl...", "quantity": 1, "unit_price": 12.5 }], "payments": [{ "kind": "dinheiro", "amount": 5 }, { "kind": "fiado", "amount": 7.5, "due_date": "2026-11-30" }, { "kind": "credito_parcelado", "amount": 90, "installments": 3, "acquirer_id": "cl...", "brand": "visa_master" }] }`,
        response: `201
{ "data": { "id": "cl...", "net_amount": 12.5, "status": "concluida", "entry_id": "cl...", "paid_amount": 5, "open_amount": 7.5 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/sales/:id",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Uma venda com itens, pagamentos e devoluções. Loja fora do vínculo: 404. Cada pagamento traz `receivables`: as parcelas vivas do cartão (as canceladas ficam de fora) com `installment`, `installments`, `gross_amount`, `net_amount`, `fee_amount`, `expected_on` (previsto) e `effective_on` e `effective_net` (o que de fato entra: mudam com a antecipação), `anticipated` e `anticipation_fee`; vazio fora do cartão. Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro.",
        response: `200
{ "data": { "id": "cl...", "status": "concluida", "items": [], "payments": [{ "id": "cl...", "kind": "credito_parcelado", "amount": 90, "installments": 3, "fee_pct": 3.5, "fee_amount": 3.15, "acquirer_id": "cl...", "acquirer_name": "Stone", "brand": "visa_master", "fee_fixed_amount": 0, "fee_rate_id": "cl...", "receivables": [{ "id": "cl...", "installment": 1, "installments": 3, "gross_amount": 30, "net_amount": 28.95, "fee_amount": 1.05, "expected_on": "2026-12-10T00:00:00.000Z", "effective_on": "2026-11-10T00:00:00.000Z", "effective_net": 28.1, "anticipated": true, "anticipation_fee": 0.85 }] }], "returns": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/sales/:id/receipt",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Os dados do papel da venda (A4 e bobina), já formatados: `numero` com 6 dígitos, loja com CNPJ e endereço numa linha (`null` no que não foi preenchido), cliente (`null` para Consumidor final), itens com a quantidade em pt-BR, pagamentos (`forma`, `valor` e, no cartão, `bandeira` e `adquirente` por extenso, nulos nas vendas antigas), rodapé e largura da bobina; `frete` (0 sem frete), `total` (itens mais frete) e `origem` (`balcao` ou `ecommerce`). Loja fora do vínculo: 404.",
        response: `200
{ "data": { "numero": "000001", "cancelada": false, "loja": { "nome": "Loja Centro", "documento": null, "endereco": null, "telefone": null, "whatsapp": null }, "cliente": null, "itens": [{ "produto": "Sal grosso (Quilo)", "quantidade": "2", "preco": 10, "total": 20 }], "pagamentos": [{ "forma": "Crédito parcelado", "valor": 20, "bandeira": "Visa/Master", "adquirente": "Stone" }], "frete": 0, "total": 20, "origem": "balcao", "largura_bobina": 80 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/sales/:id/packing-list",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "Os dados do romaneio da venda (A4 e bobina), sem nenhum valor em dinheiro: `situacao` (`ativa`, `cancelada`, `trocada` ou `devolvida`), cliente (`Consumidor final` quando não há), `pedido_para_entrega` e `endereco_de_entrega` (uma linha, só na entrega), itens com `produto`, `apresentacao` e `quantidade` em pt-BR, `linhas`, `observacoes`, vendedor e caixa. Loja fora do vínculo: 404.",
        response: `200
{ "data": { "numero": "000001", "situacao": "ativa", "pedido_para_entrega": true, "endereco_de_entrega": "Rua B, 20, Bairro Novo, Uberlândia/MG, CEP 38400-200", "cliente": { "nome": "Maria", "telefone": "34 99999-0000", "documento": "529.982.247-25" }, "itens": [{ "produto": "Sal grosso", "apresentacao": "Quilo", "quantidade": "2" }], "linhas": 1, "largura_bobina": 80 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sales/:id/cancel",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Cancela a venda inteira: `reason` obrigatório (422 `reason`). Marca as `venda` do estoque como canceladas (as aberturas de saca ficam), cancela o lançamento e, para cada pagamento recebido, grava uma saída de caixa no mesmo lugar em que entrou (cartão e cheque não geram saída de gaveta). Cartão: as parcelas futuras são canceladas, cada parcela que já caiu vira uma saída `estorno_cartao` da conta (a parcela conferida é estornada pelo valor conferido, o que de fato caiu, e nenhuma saída se foi conferida em zero) e a despesa \"Taxas de cartão\" é cancelada. Cheque `recebido` vira `devolvido_ao_cliente`; `depositado` ou `compensado`: 409 `SALE_HAS_DEPOSITED_CHECK`. Já cancelada: 409 `SALE_CANCELED`. Com devolução: 409 `SALE_HAS_RETURNS`. A saída do dinheiro que entrou na gaveta cai no turno aberto agora (não necessariamente no caixa de origem): `cash_register_id` opcional, com as recusas `CASH_CLOSED` e `CASH_REGISTER_REQUIRED` da venda; venda sem dinheiro na gaveta não precisa de turno. Venda que faturou um orçamento: o orçamento volta a aberto e pode ser faturado de novo. Venda cujo fiado entrou num acordo: 409 `VENDA_EM_ACORDO` (desde 08/11/2026; não há como desfazer o acordo). Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro.",
        request: `{ "reason": "Venda lançada em duplicidade" }`,
        response: `200
{ "data": { "id": "cl...", "status": "cancelada", "canceled_reason": "Venda lançada em duplicidade" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sales/:id/replace",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Editar a venda (Q249): cancela a antiga e registra a nova numa transação só. O corpo é o do POST de venda, sem `establishment_id` (a loja é a da venda antiga); `operation_key` obrigatória (repetir devolve a nova com 200) e `reason` opcional. Preço, desconto, `order_discount_amount` e `discount_authorization` seguem a regra do POST de venda (Q327 a Q334), com a exceção da edição: a linha com o mesmo preço da original segue valendo mesmo acima do cadastro de hoje, e o desconto que não cresceu continua autorizado por quem autorizou a original; `order_discount_amount` ausente mantém o da original. `sold_at`, `seller_id` e `quote_id` assumem os da antiga quando ausentes (o mesmo vendedor mantém o percentual gravado na antiga; outro vendedor usa o percentual de hoje dele; `seller_id: null` tira o vendedor). A antiga fica `cancelada` com `canceled_reason` \"Substituída pela venda nº N\" e `replaced_by`; a nova traz `replaces`. O estoque, a gaveta e o financeiro da antiga voltam como no cancelamento. Recusas da venda nova (ex.: 422 `payments`) desfazem tudo e a antiga segue concluída. Já cancelada: 409 `SALE_CANCELED`; com devolução: 409 `SALE_HAS_RETURNS`; venda de troca: 409 `SALE_IS_EXCHANGE`; e as recusas do cancelamento (`VENDA_EM_ACORDO`, `SALE_HAS_DEPOSITED_CHECK`, `CASH_CLOSED`, `CASH_REGISTER_REQUIRED`). Máquina usada: 422 `MACHINE_QUANTITY`, 409 `MACHINE_OTHER_STORE`, 409 `MACHINE_SOLD`, 409 `MACHINE_NO_ENTRY` e 409 `MACHINE_NOT_AVAILABLE`, todas em `items`. Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro.",
        request: `{ "operation_key": "k-11", "items": [{ "emporio_product_id": "cl...", "presentation_id": "cl...", "quantity": 1 }], "freight_amount": 20, "origin": "ecommerce", "payments": [{ "kind": "pix", "amount": 120 }], "reason": "Faltou o frete" }`,
        response: `201
{ "data": { "id": "cl...", "replaces": { "id": "cl...", "number": 41 }, "freight_amount": 20, "total_amount": 120 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sales/:id/return",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR com a loja no vínculo · o Administrativo só com a chave Devolver e trocar",
        description: "Devolução parcial. `operation_key` obrigatória (repetir devolve a gravada com 200). `refund_kind`: `dinheiro` (despesa paga mais saída da gaveta) ou `abater_fiado` (reduz o lançamento da venda, que precisa ter saldo em aberto: 422 `amount`). Cada item traz `sale_item_id` e `quantity` até o vendido menos o devolvido (422 `items`); `loss_reason` marca avariado e grava também a perda. O reembolso é proporcional ao `total` do item (já com o desconto da linha e o rateio do desconto no total): quantidade devolvida sobre a vendida, e a última fração fecha a conta, de modo que a soma nunca passa do total do item. Venda com crédito de franqueado (Q379): `amount` é o valor dos itens e `franchisee_credit` é a parte do crédito que volta junto (rateio pelo valor dos itens, com o centavo fechando na última fração); o saldo do franqueado cai o mesmo `franchisee_credit`. A devolução herda a regra da venda: com `franchisee_credit_charged` verdadeiro o cliente recebe `amount + franchisee_credit` (em qualquer forma de devolução); na venda feita em 15/12/2026 (o crédito nunca foi cobrado dele) recebe só `amount`. `seller_commission` é a parte da comissão do vendedor que volta com os itens (mesmo rateio e mesmo fechamento no centavo), e sai do saldo dele. A mercadoria volta pelo custo da venda. Venda cancelada: 409 `SALE_CANCELED`. Em dinheiro, a saída cai num turno aberto da loja: `cash_register_id` opcional, com as recusas `CASH_CLOSED` e `CASH_REGISTER_REQUIRED` da venda. Venda que tem máquina usada, seja qual for o item devolvido: 409 `MACHINE_NO_RETURN` em `items` (edite a venda para tirar outro item, ou cancele a venda). Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro.",
        request: `{ "operation_key": "k-9", "refund_kind": "dinheiro", "items": [{ "sale_item_id": "cl...", "quantity": 1, "loss_reason": "avaria" }], "reason": "Saco furado" }`,
        response: `201
{ "data": { "id": "cl...", "sale_id": "cl...", "refund_kind": "dinheiro", "amount": 12.5, "franchisee_credit": 0, "items": [] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sales/:id/exchange",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR com a loja no vínculo · o Administrativo só com a chave Devolver e trocar",
        description: "Troca: uma devolução (`items_devolvidos`) mais uma venda nova (`venda`, no formato do POST de venda, com as mesmas regras de preço do cadastro, desconto e `discount_authorization` (Q327 a Q334), e o valor devolvido proporcional ao `total` do item, inclusive `customer_id` obrigatório: 422 `customer_id` sem ele, e o Consumidor final não toma fiado nem cheque; `establishment_id` e `operation_key` são opcionais e assumem a loja da venda e `<operation_key>:venda`), numa transação. O valor devolvido paga a venda nova como pagamento `troca`, sem caixa; `venda.payments` cobre só o que sobra (422 `payments`). Se o devolvido passa da venda nova, a diferença sai da gaveta em dinheiro, e a troca não é recusada por falta de saldo. `cash_shortfall` é quanto dessa diferença a gaveta não cobria, em reais (null quando cobre, quando não há diferença a devolver e na repetição da mesma `operation_key`; para o Administrativo também é null quando o caixa foi aberto por outra pessoa). A venda nova e a diferença caem num turno aberto: `cash_register_id` opcional (no topo ou em `venda`), com as recusas `CASH_CLOSED` e `CASH_REGISTER_REQUIRED` da venda. A venda nova nasce sempre como retirada (`for_delivery: false`): os campos de pedido para entrega de `venda` são ignorados. Venda que tem máquina usada, seja qual for o item devolvido: 409 `MACHINE_NO_RETURN` em `items_devolvidos` (edite a venda para tirar outro item, ou cancele a venda). Máquina usada nos itens novos é sempre recusada: 409 `MACHINE_NO_RETURN` em `items` (devolva o item e faça uma venda nova). Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro.",
        request: `{ "operation_key": "k-10", "items_devolvidos": [{ "sale_item_id": "cl...", "quantity": 1 }], "venda": { "items": [{ "emporio_product_id": "cl...", "presentation_id": "cl...", "quantity": 1 }], "payments": [{ "kind": "dinheiro", "amount": 3 }] } }`,
        response: `201
{ "data": { "devolucao": { "id": "cl...", "refund_kind": "troca", "amount": 12.5, "franchisee_credit": 0 }, "venda": { "id": "cl...", "exchange_return_id": "cl..." }, "cash_shortfall": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/sales/:id/delivery",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Administrativo em todas as lojas; Gestor, Vendedor e Caixa nas lojas deles (o Fiscal e o Financeiro não)",
        description: "Muda o pedido para entrega de uma venda fechada: só as nove colunas (`for_delivery`, `delivery_address_kind` e a cópia `delivery_*`) e uma linha `venda.pedido_para_entrega` no Histórico; estoque, caixa e financeiro não mudam, e o cliente da venda também não. `for_delivery` obrigatório (422 `for_delivery`); `true` pede `delivery_address_kind` (`principal`, `cadastro_entrega` ou `outro`, este com os campos `delivery_*`), com as recusas da venda (422 em `customer_id`, `delivery_address_kind` ou no campo `delivery_*`). O mesmo valor de hoje devolve a venda sem gravar nem registrar. A leitura é a de `GET /sales/:id`: venda de outra loja, de outra conta ou, para o Caixa, que não é de hoje: 404. Sem permissão: 403 `FORBIDDEN`. Venda cancelada ou trocada: 422 sem campo (a da troca muda na venda nova). Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro.",
        request: `{ "for_delivery": true, "delivery_address_kind": "outro", "delivery_zip": "38400-200", "delivery_street": "Rua B", "delivery_number": "20", "delivery_district": "Bairro Novo", "delivery_city": "Uberlândia", "delivery_state": "MG" }`,
        response: `200
{ "data": { "id": "cl...", "for_delivery": true, "delivery_address_kind": "outro", "delivery_address": { "zip": "38400200", "street": "Rua B", "number": "20", "complement": null, "district": "Bairro Novo", "city": "Uberlândia", "state": "MG" } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/quotes",
        auth: "Sessão · emporio:write · quem vende na loja (Dono, Gerente geral, Gestor, Vendedor e Caixa nas lojas dele, e Administrativo em todas)",
        description: "Salva um orçamento (entrega 4). Não mexe em estoque, caixa nem financeiro. A mesma apresentação em duas linhas é recusada: 422 `items` (Q384; vale também no PATCH). `operation_key` obrigatória e única na conta: repetir devolve o orçamento gravado com 200 (primeira vez: 201). `customer_id` (o cliente do Empório; antes `contact_id`) obrigatório: sem ele, 422 `QUOTE_CUSTOMER_REQUIRED` em `customer_id` (\"Escolha o cliente do orçamento. Quem não quer se identificar entra como Consumidor final.\"). O Consumidor final serve. Os outros clientes precisam só de nome e telefone, PF ou PJ (CPF, CNPJ e endereço principal ficam para finalizar a venda, e o orçamento para entrega também não os exige; o endereço de entrega segue exigido), senão 422 `QUOTE_CUSTOMER_INCOMPLETE` em `customer_id`, com a falta na frase (\"Complete o cadastro do cliente antes de salvar o orçamento. Informe o telefone.\"). Vendedor, preço e desconto seguem a regra da venda: `seller_id` é opcional, como na venda (ausente vale o vendedor ligado a quem lança; `null` é sem vendedor; inexistente, arquivado ou de outra conta, 422 `INVALID_SELLER`; com franqueado no corpo, 422 `SELLER_AND_FRANCHISEE`); a resposta traz `seller_id` e `seller_name`; preço e desconto (desde 16/11/2026, Q327 a Q334) como na venda: o preço vem do cadastro e `unit_price` abaixo é desconto e acima é acréscimo (Q520; com `discount_pct` juntos: 422 `items`; sem preço cadastrado: 422 `items`); `discount_pct` por item e `order_discount_amount` no total (acima dos itens: 422 `order_discount_amount`); desconto acima do `max_discount_pct` da loja só pelo gestor da loja ou com `discount_authorization` do PIN do gestor (senão 403 `DISCOUNT_ABOVE_LIMIT` em `items`; autorização inválida: 403 `DISCOUNT_AUTHORIZATION_INVALID` em `discount_authorization`); preço de cadastro R$ 0,00 é brinde, e orçamento só de brinde (total zero): 422 `items`. O orçamento guarda `order_discount_amount` e `discount_authorized_by_user_id`: ao faturar dentro da validade, a venda herda o desconto no total (se o corpo não traz `order_discount_amount`) e a autorização, desde que nenhuma linha fique abaixo do que o orçamento garantiu. Número próprio por conta (`numero` com 6 dígitos, separado do da venda). `valid_until` (AAAA-MM-DD) = hoje em Brasília mais `quote_validity_days` das configurações (7 sem configuração); vale até o fim desse dia. A resposta é a mesma do GET. Pedido para entrega (opcional): `for_delivery` (booleano; ausente ou `false` é retirada, e os outros campos são ignorados), `delivery_address_kind` (`principal`, `cadastro_entrega` ou `outro`) e, só no `outro`, `delivery_zip`, `delivery_street`, `delivery_number`, `delivery_complement`, `delivery_district`, `delivery_city` e `delivery_state`. Marcado, o cliente precisa ser de verdade (o Consumidor final: 422 `customer_id`), mas o orçamento NÃO exige CPF, cadastro completo nem endereço de entrega: o endereço é opcional até fechar a venda (sem `delivery_address_kind`, salva com a marca e sem endereço; `principal` ou `cadastro_entrega` salva o que o cadastro tiver; `outro` só recusa valor fora do formato, 422 no campo `delivery_*`). A visão traz `pendencias_para_venda` (lista de frases como \"CPF do cliente\", \"CNPJ\", \"Endereço principal\", \"Endereço de entrega\"; vazia quando pode faturar). Ao faturar valem as regras da venda (422 `DELIVERY_CUSTOMER_INCOMPLETE` em `customer_id`, `delivery_address_kind` ou `delivery_*`), e o orçamento continua aberto na recusa. O endereço informado é COPIADO para o orçamento (o cadastro do cliente nunca muda, e editá-lo depois não altera a cópia). A resposta e o GET trazem `for_delivery`, `delivery_address_kind` e `delivery_address` (`zip`, `street`, `number`, `complement`, `district`, `city`, `state`; nulo na retirada). O resumo no Histórico termina com \", para entrega\". `based_on_quote_id` (opcional, Q286, \"novo orçamento a partir deste\"): o orçamento de origem, que precisa ser visível ao usuário, senão 404 no campo `based_on_quote_id`; a visão traz `based_on` (`id`, `number`) e o original passa a listar o novo em `derived`; o resumo no Histórico cita o número de origem. Crédito do franqueado (Q309): `franchisee_id` e `franchisee_credit` opcionais, com as mesmas recusas da venda; `total_amount` = `net_amount + freight_amount + franchisee_credit` (o cliente paga o crédito, Q504; o orçamento não tem a coluna `franchisee_credit_charged`); o PATCH regrava o corpo inteiro (ausente = sem crédito); ao faturar, a venda nasce com os dois e com `franchisee_credit_charged` verdadeiro. Frete (Q326, desde 16/11/2026): `freight_amount` opcional, de 0 para cima (negativo: 422 `freight_amount`), cobrado do cliente e fora do `net_amount`, como na venda; sai em linha própria no impresso; no PATCH, ausente mantém o frete do orçamento; \"a partir deste\" copia o da origem se o corpo não traz; ao faturar sem `freight_amount` no corpo, a venda nasce com o frete do orçamento. Máquina usada entra uma por vez: 422 `MACHINE_QUANTITY` em `items`. Só produto do tipo `venda` se vende: matéria-prima e material de uso e consumo são recusados com 422 `items`.",
        request: `{ "operation_key": "k-q1", "establishment_id": "cl...", "customer_id": "cl...", "seller_id": "cl...", "items": [{ "emporio_product_id": "cl...", "presentation_id": "cl...", "quantity": 2, "unit_price": 19 }], "notes": "Entregar na sexta", "for_delivery": true, "delivery_address_kind": "principal" }`,
        response: `201
{ "data": { "id": "cl...", "number": 1, "numero": "000001", "situacao": "aberto", "valid_until": "2026-11-12", "net_amount": 38, "discount_amount": 2, "sale": null, "vendas": [], "for_delivery": true, "delivery_address_kind": "principal", "delivery_address": { "zip": "38400000", "street": "Rua A", "number": "10", "complement": null, "district": "Centro", "city": "Uberlândia", "state": "MG" }, "items": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/quotes",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403)",
        description: "A lista de orçamentos das lojas que o usuário vê, paginada, por padrão do mais novo para o mais antigo. Filtros: `establishment_id` (loja fora do vínculo: 404), `situacao` (`acompanhamento`, o padrão, traz aberto e vencido; `aberto`, `vencido`, `faturado`, `cancelado`, `todos`, este com os cancelados; outro valor: 422 em `situacao`) e `q`. Paginação (desde 18/11/2026): `page` (padrão 1, de 1 para cima; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`, pelo número do orçamento; outro valor: 422 em `order`). Sem `page` nem `per_page`, o `limit` antigo (máximo 500) continua valendo como tamanho da primeira página. O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. A busca `q`: só dígitos (1 a 6) também casa o número do orçamento (`12` acha `000012`); 3 ou mais dígitos casam o telefone e o documento do cliente só pelos dígitos, com ou sem máscara; texto casa o nome do cliente sem acento nem caixa. Cada linha: `id`, `number`, `numero`, `loja`, `cliente`, `telefone`, `valor`, `criado_em`, `valid_until`, `situacao`, `venda_numero` (a venda ativa que faturou), `venda_id` (o id dessa venda, ou null), `customer_id` (o id do cliente, ou null) e `vendedor`.",
        response: `200
{ "data": [{ "id": "cl...", "number": 12, "numero": "000012", "loja": "Loja 1", "cliente": "João Mendes", "customer_id": "cl...", "telefone": "(34) 99999-0000", "valor": 40, "criado_em": "2026-11-05T14:00:00.000Z", "valid_until": "2026-11-12", "situacao": "aberto", "venda_numero": null, "venda_id": null, "vendedor": "Ana" }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/quotes/:id",
        auth: "Sessão · emporio:write · quem vende na loja do orçamento (Dono, Gerente geral, Gestor, Vendedor e Caixa nas lojas dele, e Administrativo em todas)",
        description: "Edita o orçamento aberto ou vencido, no mesmo número (Q285). Mesmo corpo do POST, sem `operation_key` e sem `establishment_id` (a loja não muda), com as mesmas validações da criação (cliente: só nome e telefone, CPF, CNPJ e endereço principal ficam para finalizar a venda; vendedor, preço do cadastro, desconto por item e no total, limite e `discount_authorization`, pedido para entrega); `order_discount_amount` ausente no PATCH regrava sem desconto no total. Regrava cliente, vendedor, itens (troca a lista inteira), desconto, `notes` e entrega. Toda edição renova a validade (hoje em Brasília mais `quote_validity_days`) e atualiza os preços: o preço sugerido de cada item passa a ser o de hoje. Registra `orcamento.editar` no Histórico, com o que mudou (itens, total, validade). Devolve a mesma visão do GET. Faturado: 409 `QUOTE_ALREADY_INVOICED`; cancelado: 409 `QUOTE_CANCELED`; de outra conta ou de loja fora do vínculo: 404. Editar, cancelar e faturar disputam o mesmo orçamento: quem chegar depois recebe a recusa acima. Máquina usada entra uma por vez: 422 `MACHINE_QUANTITY` em `items`.",
        request: `{ "customer_id": "cl...", "seller_id": "cl...", "items": [{ "emporio_product_id": "cl...", "presentation_id": "cl...", "quantity": 3, "unit_price": 19 }], "notes": "Entregar na sexta" }`,
        response: `200
{ "data": { "id": "cl...", "number": 1, "numero": "000001", "situacao": "aberto", "valid_until": "2026-11-17", "net_amount": 57, "items": [] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/quotes/:id/cancel",
        auth: "Sessão · emporio:write · quem vende na loja do orçamento (Dono, Gerente geral, Gestor, Vendedor e Caixa nas lojas dele, e Administrativo em todas)",
        description: "Cancela o orçamento aberto ou vencido, com motivo, de forma definitiva (Q287). `reason` obrigatório (422 no campo `reason`). Grava `canceled_at`, `canceled_by` e `canceled_reason`, e `situacao` passa a `cancelado`; o cancelado sai do acompanhamento, não se edita nem se fatura (409 `QUOTE_CANCELED`, no faturamento com campo `quote_id`). Registra `orcamento.cancelar` no Histórico, com o motivo. Faturado: 409 `QUOTE_ALREADY_INVOICED` (cancela-se a venda, que reabre o orçamento); já cancelado: 409 `QUOTE_CANCELED`. Devolve a mesma visão do GET.",
        request: `{ "reason": "Cliente desistiu" }`,
        response: `200
{ "data": { "id": "cl...", "numero": "000001", "situacao": "cancelado", "canceled_at": "2026-11-10T15:00:00.000Z", "canceled_by": { "id": "cl...", "name": "Ana" }, "canceled_reason": "Cliente desistiu" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/quotes/lookup",
        auth: "Sessão · emporio:read · quem vende na loja (Caixa incluído, nas lojas dele) e o Financeiro (todas as lojas, só leitura) · e Fiscal e Administrativo",
        description: "Acha o orçamento pelo número impresso, na loja informada: `establishment_id` e `number` (aceita `12` ou `000012`) são obrigatórios (422 no campo que faltar ou vier fora do formato). Devolve a mesma visão de `GET /api/v1/emporio/quotes/:id`. Número que não existe, ou que é de outra loja ou conta: 404 `QUOTE_NOT_FOUND` em `number`. Loja fora do vínculo: 404 em `establishment_id`.",
        response: `200
{ "data": { "id": "cl...", "numero": "000012", "situacao": "aberto", "items": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/quotes/:id",
        auth: "Sessão · emporio:read · quem vende na loja do orçamento (Caixa incluído), e o Financeiro, que lê o de qualquer loja (só leitura) · e Fiscal e Administrativo",
        description: "Um orçamento: loja, cliente (`id`, `name`, `phone`, `document`), vendedor e quem salvou, `valid_until`, `situacao` derivada (`cancelado` com `canceled_at`; senão `faturado` com venda ativa; senão `vencido` depois de `valid_until` em Brasília; senão `aberto`), `sale` (a venda ativa que o faturou) e `vendas` (todas as que saíram dele), mais `canceled_at`, `canceled_by` (`id`, `name`), `canceled_reason`, `based_on` (`id`, `number`, o orçamento de origem) e `derived` (os feitos a partir deste). Cada item traz `preco_orcado`, `preco_hoje` (nulo sem preço na loja), `preco_que_vale` (dentro da validade, o menor entre o orçado e o de hoje; vencido, o de hoje), `preco_de_referencia` (a referência do desconto ao faturar hoje: dentro da validade, o menor entre o de hoje e o `preco_sugerido`; vencido, o de hoje), `mudou`, `saldo_base` (o saldo da loja na unidade-base) e `falta`. De outra conta ou de loja fora do vínculo: 404. `customer.archived` é verdadeiro quando o cliente do orçamento está arquivado.",
        response: `200
{ "data": { "id": "cl...", "numero": "000001", "situacao": "aberto", "customer": { "id": "cl...", "name": "Seu Zé", "phone": "11999990000", "document": "39053344705", "archived": false }, "items": [{ "produto": "Sal grosso", "apresentacao": "Quilo", "quantity": 2, "preco_orcado": 19, "preco_sugerido": 20, "preco_hoje": 20, "preco_que_vale": 19, "preco_de_referencia": 20, "mudou": false, "saldo_base": 100, "falta": false, "total": 38 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/receivables",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado",
        description: "O fiado em aberto, por cliente: `owed`, `oldest_due_date`, `overdue_amount` e os lançamentos com o saldo de cada um. O saldo é o valor menos a soma dos pagamentos. Filtros: `establishment_id`, `customer_id` (antes `contact_id`). Cada cliente vem com `customer_id` e `customer_name` (antes `contact_id` e `contact_name`). 2b-2 (aditivo): cada lançamento traz `expected_on` (a previsão de liquidação, AAAA-MM-DD, ou nulo) e `category`. Onda 3 (aditivo): com `view=archived` a mesma rota devolve as contas a receber arquivadas (parcelas `cancelled` com a marca), da mais recente para a mais antiga, no lugar do fiado, com os filtros `establishment_id` e `customer_id`; cada linha traz `entry_id`, `group_id`, `installment_no`, `description`, `customer_id`, `customer_name` (cliente ou nome de Outros), `establishment_id`, `establishment_name`, `amount`, `due_date`, `archived_at` e `archive_reason`.",
        response: `200
{ "data": [{ "customer_id": "cl...", "customer_name": "Seu Zé", "owed": 80, "oldest_due_date": "2026-11-30T03:00:00.000Z", "overdue_amount": 0, "entries": [{ "entry_id": "cl...", "open": 80 }] }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/receivables",
        auth: "Sessão · emporio:write · Gestor nas lojas vinculadas; Financeiro, Gerente geral e Dono nas lojas acessíveis",
        description: "Cria uma conta a receber manual (RF-FIN-008) em 1 a 60 parcelas. Exige `establishment_id`, `cost_center_id` (folha ativa de RECEITA: despesa dá 409 `TYPE_MISMATCH`, nó com subcentros 409 `NOT_A_LEAF`, inativo 409 `COST_CENTER_INACTIVE`), `description` (até 200), `amount`, `issued_on` e `parcelas` (`[{ amount, due_date }]`). O devedor é `customer_id` (cliente ativo do Empório) OU `other_name` (nome livre), exatamente um (422 em `customer_id`). As parcelas somam o `amount` ao centavo (422 `TOTAL_MISMATCH` em `parcelas`) e cada vencimento é igual ou depois de `issued_on` (422 `parcelas`). `document` (contrato, nota ou recibo) e `notes` são opcionais; `document` vai até 60 caracteres. Cada parcela é um lançamento de receita (`category` \"Conta a receber avulsa\") com `installment_no` de 1 a N no mesmo grupo. Com cliente, entra em A receber, na ficha e no limite do cliente; de nome livre, aparece só pelo `entry_id` e se recebe com `linhas` sem cliente em `POST /receivables/receive`. Fica fora do Resultado da Loja. Grava no Histórico (`receber.avulsa.criar`).",
        request: `{ "establishment_id": "cl...", "customer_id": "cl...", "cost_center_id": "cl...", "description": "Contrato de safra", "amount": 3000, "issued_on": "2026-12-01", "document": "NF 123", "parcelas": [{ "amount": 1000, "due_date": "2026-12-10" }, { "amount": 1000, "due_date": "2027-01-10" }, { "amount": 1000, "due_date": "2027-02-10" }] }`,
        response: `201
{ "data": { "group_id": "9b1d...", "entries": [{ "id": "cl...", "installment_no": 1, "amount": 1000, "due_date": "2026-12-10T00:00:00.000Z" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/receivables/:id/cancel",
        auth: "Sessão · emporio:write · Gestor nas lojas vinculadas; Financeiro, Gerente geral e Dono",
        description: "Arquivar a conta a receber manual (o antigo Cancelar), sem recebimento, com `reason` (422 `reason` se vazio). A parcela fica `cancelled` com a marca de arquivada (`archived_at`) e a nota `Arquivada: <motivo>`. Com baixa registrada: 422 `ENTRY_HAS_PAYMENTS`; já cancelada: 409 `ENTRY_CANCELED`; lançamento direto: 409 `DIRECT_ENTRY`; outra categoria ou fora do alcance: 404. `whole_group: true` arquiva também as outras parcelas do grupo que seguem abertas e sem baixa (`kept_ids` lista as que ficaram). Grava no Histórico (`receber.avulsa.cancelar`, \"Conta arquivada\").",
        request: `{ "reason": "Contrato desfeito", "whole_group": true }`,
        response: `200
{ "data": { "cancelled_ids": ["cl...", "cl..."], "kept_ids": [], "archived_at": "2026-12-08T15:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/receivables/:id/unarchive",
        auth: "Sessão · emporio:write · Gestor nas lojas vinculadas; Financeiro, Gerente geral e Dono",
        description: "Traz de volta UMA parcela arquivada, sem corpo e sem motivo: volta a `pending`, sem a marca, com a nota `Voltou do arquivo.`. As irmãs do grupo continuam arquivadas. Parcela sem a marca (inclui a cancelada pelo sistema): 422 `ENTRY_NOT_ARCHIVED`. Mês fechado: a mesma recusa do arquivar. Outra categoria, de outro tenant ou fora do alcance: 404. Grava no Histórico (`receber.avulsa.desarquivar`).",
        response: `200
{ "data": { "entry_id": "cl...", "status": "pending", "archived_at": null }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/direct-entries",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (Gestor, Vendedor e Caixa: 403)",
        description: "Lançamento direto (RF-FIN-042, C18): entrada ou saída de dinheiro que já nasce liquidada, num título só e numa transação só. Exige `operation_key`, `nature` (`entrada` ou `saida`), `establishment_id`, `occurred_on` (hoje ou antes; futura: 422 `occurred_on`; na gaveta é sempre hoje), `amount`, `description`, `cost_center_id` (folha de RECEITA na entrada, de DESPESA na saída: `TYPE_MISMATCH` em `cost_center_id`) e `place` (`{ cash_register_id }` da gaveta OU `{ bank_account_id }`; vazio ou os dois: 422 `place`). Entrada: `customer_id` ou `other_name` (sem nenhum, o devedor vira \"Sem identificação\"); saída: `supplier_id` ou `other_name`, um dos dois obrigatório (C160; sem nenhum, 422 `supplier_id` com \"Escolha para quem é a conta: um fornecedor ou o nome de quem recebe.\"). Conta de outra empresa da loja: 409 `EMPRESAS_DIFERENTES` em `place`. Saída da gaveta sem saldo: 409 `INSUFFICIENT_CASH`; saída de conta bancária sem saldo: 409 `SALDO_NEGATIVO_CONFIRMAR` (com `details.saldo_atual` e `saldo_resultante`), e reenviar com `confirmar_saldo_negativo: true` segue. O título (`emporio_direct`) não aparece em A pagar nem em A receber e recusa adiar, corrigir e cancelar (409 `DIRECT_ENTRY`). Chave repetida com o mesmo conteúdo devolve o lançamento gravado com 200; outro conteúdo: 409 `CONFLICT` em `operation_key`. Grava no Histórico (`lancamento.direto.criar`). O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`.",
        request: `{ "operation_key": "k-30", "nature": "saida", "establishment_id": "cl...", "occurred_on": "2026-12-01", "amount": 20, "description": "Chaveiro", "cost_center_id": "cl...", "other_name": "Chaveiro", "place": { "bank_account_id": "cl..." } }`,
        response: `201
{ "data": { "entry_id": "cl...", "nature": "saida", "establishment_id": "cl...", "occurred_on": "2026-12-01", "amount": 20, "description": "Chaveiro", "cost_center_id": "cl...", "customer_id": null, "supplier_id": null, "other_name": "Chaveiro", "place": { "cash_register_id": null, "bank_account_id": "cl..." }, "settlement_id": "cl...", "financial_payment_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/direct-entries/:id/reverse",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono",
        description: "Estorna o valor inteiro da baixa do lançamento direto e deixa o título cancelado, na mesma transação (nada sobra em A pagar ou A receber). Exige `reason` (422 `reason`) e `operation_key`; `confirmar_saldo_negativo` opcional. Inverte o movimento exato (`estorno_baixa`). Já estornado: 409 `PAYMENT_ALREADY_REVERSED`; gaveta sem saldo para a devolução: 409 `INSUFFICIENT_CASH`; título que não é lançamento direto: 404; chave repetida do mesmo estorno devolve 200, de outro lançamento 409 `CONFLICT`. Grava no Histórico (`lancamento.direto.estornar`). Conta que compõe o custo de máquina usada já vendida: 409 `ENTRY_IN_SOLD_MACHINE` em `entry_id`.",
        request: `{ "operation_key": "k-31", "reason": "Lançado errado" }`,
        response: `201
{ "data": { "entry_id": "cl...", "settlement_id": "cl...", "amount": 20 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/receivables/receive",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR com a loja no vínculo · o Administrativo em todas as lojas",
        description: "Recebe fiado sem criar venda. `operation_key` obrigatória (repetir devolve o recebimento gravado com 200). `kind`: `dinheiro` (entra na gaveta da loja) ou `pix` (conta PIX da loja, ou `bank_account_id`). Com `entry_id` paga aquele lançamento; sem ele distribui da VENDA mais antiga para a mais nova. Valor acima do devido: 422 `amount`. Em dinheiro, exige um turno aberto (`cash_register_id` opcional, recusas `CASH_CLOSED` e `CASH_REGISTER_REQUIRED` como na venda); em PIX, leva o turno quando houver um. `received_on` (AAAA-MM-DD, opcional, padrão hoje) é o dia em que o dinheiro caiu: vai de hoje menos 31 a hoje mais 31 dias (fora: 422 `received_on`, \"A data precisa estar entre DD/MM/AAAA e DD/MM/AAAA.\"). Só Financeiro, Gerente geral e Dono mudam a data (outros: 403 `received_on`, \"Só o Financeiro, o Gerente geral e o Dono mudam a data.\"); dinheiro na gaveta é sempre de hoje (422 `received_on`, \"Dinheiro na gaveta é sempre de hoje.\"). Data de outro dia grava o movimento ao meio-dia de Brasília e o Histórico cita a data. Desde a Entrega 2b, `linhas` (`[{ entry_id?, method: \"dinheiro\"|\"pix\", amount, bank_account_id?, cash_register_id?, discount?, interest?, fine?, other_charges? }]`) recebe com vários meios e contas: cada linha é uma baixa própria, `amount` do pedido vira o total opcional (diferente da soma: 422 `TOTAL_MISMATCH` em `linhas`), `kind` e `amount` ficam opcionais e `kind` da resposta vira `misto` quando há mais de um meio. Entrega 3 (aditivo): a linha `method: \"cheque\"` leva `check` (`{ number?, bank?, agency?, account?, holder_name?, holder_document?, good_for?, notes? }`, tudo opcional: o cheque pode nascer \"A completar\") e exige o cliente (`customer_id` da linha ou do pedido; sem ele, 422 `linhas`). `amount` é o valor do cheque (o que o cliente entrega), distribuído pelos títulos do cliente como o dinheiro e o PIX, então pode gerar várias baixas; todas levam o cheque (`emporio_check_id`). O cheque nasce `recebido`, sem venda, ligado à liquidação e ao cliente, com `holder_name` vazio quando o emitente não vem (nunca se copia o nome do cliente); `holder_document` aceita máscara, grava só os dígitos e recusa CPF ou CNPJ inválido (422 `linhas`). A baixa do cheque NÃO move caixa: o dinheiro só entra na conta na compensação (`checks/:id/clear`); as linhas de dinheiro e PIX da mesma liquidação seguem como sempre. A resposta traz `check_ids` (os cheques da liquidação; vazio sem cheque). Repetir a chave devolve o mesmo recebimento e não cria outro cheque. Estornar a liquidação (`settlements/:id/reverse`) devolve ao cliente o cheque ainda na carteira (`recebido` ou `reapresentado` vira `devolvido_ao_cliente`); cheque depositado, compensado ou repassado recusa a liquidação inteira com 409 `CHECK_LEFT_WALLET` (o caminho é a devolução do cheque, `checks/:id/return`, que estorna todas as baixas dele). Estornar UMA baixa paga com cheque (`payments/:id/reverse`): 409 `CHECK_IN_PAYMENT`. Cada parte da resposta traz `method` e `customer_id`. Em `linhas`, `customer_id` do pedido é opcional: a linha com `entry_id` de uma conta a receber de nome livre (sem cliente) dispensa o cliente, e uma linha sem `entry_id` segue exigindo (422 `linhas`). Q412: só a gestão (Gestor da loja, Financeiro, Gerente geral e Dono) dá desconto; Vendedor, Caixa e Administrativo recebem sem desconto, e um pedido com `discount` desses papéis recebe 403 `DISCOUNT_NOT_ALLOWED` em `discount` sem gravar nada. Todo desconto exige `discount_reason` (422 `DISCOUNT_REASON_REQUIRED`, não só o que zera o dinheiro). Entrega 4c-3 (aditivo, juros e multa automáticos, desligados por padrão): com regra ativa para o título e atraso depois da carência, `interest` e `fine` ausentes ou nulos entram sozinhos, calculados sobre o principal da baixa, e saem do dinheiro antes do principal. Mandar menos que o calculado (inclusive `0`) é só da gestão (403 `CHARGES_WAIVER_NOT_ALLOWED` em `interest` ou `fine`) e exige `charges_waiver_reason`, até 300 caracteres, por linha (422 `CHARGES_WAIVER_REASON_REQUIRED` em `charges_waiver_reason`); o Histórico grava `encargos.dispensa`.",
        request: `{ "operation_key": "k-11", "customer_id": "cl...", "establishment_id": "cl...", "amount": 50, "kind": "pix", "received_on": "2026-11-18" }`,
        response: `201
{ "data": { "amount": 50, "kind": "dinheiro", "parts": [{ "entry_id": "cl...", "amount": 50 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/variable-expense-rules",
        auth: "Sessão · emporio:read · só OWNER e ADMIN (403 `FORBIDDEN`); com vínculo, só as lojas dele",
        description: "Regras do \"Vendeu, Pagou\" (F4a, Q97). Filtros: `establishment_id`, `incluir_arquivados=1`. Cada venda copia a regra que casou: mudar a regra não mexe nas vendas passadas.",
        response: `200
{ "data": [{ "id": "cl...", "establishment_id": "cl...", "name": "Comissão", "kind": "percentual", "value": 5, "payment_kind": null, "emporio_product_id": null, "presentation_id": null, "presentation_name": null, "packaging_emporio_product_id": null, "archived_at": null }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/variable-expense-rules",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Cria a regra da loja. `cost_center_id` opcional (folha ativa de despesa; sem ele, \"A classificar\"; recusas `NOT_A_LEAF`, `COST_CENTER_INACTIVE`, `TYPE_MISMATCH` em `cost_center_id`); a despesa gerada em cada venda herda o centro. `kind`: `percentual` (value de 0 a 100, sobre o total dos itens que casam; com `payment_kind`, só a parte paga naquela forma), `fixo_por_venda` (R$ uma vez por venda), `por_unidade` (R$ por unidade vendida) ou `embalagem` (quantidade na unidade-base do produto de `packaging_emporio_product_id`, obrigatório e só aqui, baixada do estoque pelo custo médio; nunca bloqueia a venda). `emporio_product_id` e `presentation_id` filtram os itens. `presentation_name` (desde 10/11/2026, texto de até 120) filtra pelo NOME da apresentação em qualquer produto (\"FRANQUIA\"; compara sem maiúscula, acento e espaço nas pontas): é exclusivo com `presentation_id` e só vale com `emporio_product_id` nulo (422 `presentation_name`). Percentual, fixo e por unidade geram uma conta a pagar por venda (categoria = nome da regra) com vencimento no último dia do mês da venda. Recusas: 422 `name` (vazio ou nome de lançamento reservado), `kind`, `value`, `payment_kind`, `emporio_product_id`, `presentation_id`, `presentation_name`, `packaging_emporio_product_id`. O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`. Material de uso e consumo não entra em regra (ao criar, editar ou reativar): 422 `PRODUTO_DE_USO_E_CONSUMO` em `packaging_emporio_product_id`, `emporio_product_id` ou `presentation_id`. Arquivar continua permitido.",
        request: `{ "establishment_id": "cl...", "name": "Comissão", "kind": "percentual", "value": 5, "payment_kind": "pix" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Comissão", "kind": "percentual", "value": 5, "payment_kind": "pix" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/variable-expense-rules/:id",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Edita a regra (inclusive `cost_center_id`, que vale para as vendas novas) ou a arquiva (`archived: true`; `false` reativa). Mesmas recusas do cadastro. O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`. Material de uso e consumo não entra em regra (ao criar, editar ou reativar): 422 `PRODUTO_DE_USO_E_CONSUMO` em `packaging_emporio_product_id`, `emporio_product_id` ou `presentation_id`. Arquivar continua permitido.",
        request: `{ "value": 6 }`,
        response: `200
{ "data": { "id": "cl...", "value": 6, "archived_at": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/fixed-expenses",
        auth: "Sessão · emporio:read · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403); com vínculo, só as despesas que têm loja dele",
        description: "Despesas fixas mensais (F4a, Q100) com o rateio, `generated_until` (último mês com conta gerada), `months_ahead` e `needs_renewal` (verdadeiro quando faltam menos de 3 meses gerados). `incluir_encerradas=1` traz as encerradas. `establishment_id=` traz só os modelos com parte nessa loja (loja fora do alcance: 404 `establishment_id`).",
        response: `200
{ "data": [{ "id": "cl...", "name": "Aluguel", "category": "Aluguel", "amount": 3000, "due_day": 10, "split_kind": "percentual", "starts_on": "2026-11-01", "ended_at": null, "splits": [{ "establishment_id": "cl...", "establishment_name": "Loja Centro", "value": 60 }, { "establishment_id": "cl...", "establishment_name": "Loja Norte", "value": 40 }], "generated_until": "2027-10", "months_ahead": 12, "needs_renewal": false }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/fixed-expenses",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Cria o modelo (`cost_center_id` opcional, folha ativa de despesa; sem ele, \"A classificar\"; as contas herdam o centro) e gera 12 meses a partir de `starts_on` (padrão: o mês atual): uma conta a pagar pendente por loja e mês, no `due_day` (no mês curto, o último dia). `split_kind` `percentual` fecha 100 e `valor` fecha o `amount` (422 `splits`); no percentual o centavo que sobra vai na primeira loja. Outras recusas: 422 `name`, `amount`, `due_day`, `split_kind`. `category` omitida usa o nome. Desde 08/11/2026 (entrega 4, Q236, Q240): `split_kind` tem cinco valores, `percentual`, `valor` e os automáticos `faturamento` (faturamento líquido do mês anterior de cada loja), `area` (`area_m2`) e `funcionarios` (`employees_count`). Nos automáticos `splits` é opcional (dispensado), a divisão é entre TODAS as lojas ativas e é calculada quando a ocorrência do mês nasce: só a do mês corrente nasce no ato (`months_ahead` 1), e a do mês seguinte nasce no primeiro acesso do Empório naquele mês. Loja sem base recebe zero, e se nenhuma tem base a divisão é em partes iguais; os dois casos vêm em `avisos`, e `base_label` diz a base usada. Quem não vê todas as lojas (vínculo a uma loja) e pede um automático: 403 `CRITERIO_SEM_LOJAS` em `split_kind`. Entrega 4b (C40, aditivo): `advance_months` (inteiro de 0 a 12, padrão 0; fora disso 422 `advance_months`) faz o modelo automático gerar, ao acessar, o mês atual e os próximos `advance_months` meses, sem duplicar; `PATCH` também o aceita, subir gera os meses que faltam e voltar a 0 não apaga nada. Os modelos de rateio manual não mudam. Entrega 4b (C42, aditivo): `kind` (`pagar`, padrão, ou `receber`) cria um recorrente a receber: em vez de conta a pagar, cada loja e mês gera uma conta a receber avulsa (a mesma de `POST /emporio/receivables`, sem venda), com o devedor `customer_id` (cliente ativo) OU `other_name` (nome livre), nunca os dois nem nenhum (422 `customer_id`; devedor em despesa a pagar também recusa). No `receber`, `cost_center_id` é obrigatório e precisa ser folha de receita (422 ou 409 `TYPE_MISMATCH` em `cost_center_id`); no `pagar`, de despesa. `kind` desconhecido: 422 `kind`. A antecedência, a mudança de valor e a confirmação uma a uma valem igual (\"com baixa\" é recebimento). A lista devolve `kind`, `customer_id`, `customer_name` e `other_name`. Despesa a pagar (C160, C161, aditivo): exige o destinatário, `supplier_id` (fornecedor ativo; de outro tenant ou inexistente: 404; arquivado: 422) OU `other_name` (nome livre, até 200 caracteres), nunca os dois nem nenhum (422 `supplier_id` com \"Escolha para quem é a conta: um fornecedor ou o nome de quem recebe.\"); cada conta gerada leva o destinatário, e o PATCH que o troca vale para as contas abertas e sem pagamento (as pagas não mudam). Modelo antigo sem destinatário: editar exige mandar um (422 `supplier_id`). A lista e a resposta devolvem `supplier_id` e `supplier_name` (o nome do fornecedor ou o `other_name`). Despesa a receber com `supplier_id`: 422 `supplier_id`. O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`.",
        request: `{ "name": "Energia elétrica", "amount": 1380, "due_day": 15, "split_kind": "faturamento", "starts_on": "2026-11-01" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Energia elétrica", "amount": 1380, "split_kind": "faturamento", "base_label": "Faturamento de outubro/2026", "avisos": [], "months_ahead": 1, "needs_renewal": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/fixed-expenses/:id",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Edita o modelo (`cost_center_id` novo também muda o centro das contas sem pagamento da janela). As contas dos meses do atual em diante que não têm pagamento são refeitas (valor e vencimento; o VALOR das contas que já existem só é reescrito quando o PATCH muda `amount`, `split_kind` ou `splits`: renomear ou mudar o vencimento não aplica uma mudança de valor pendente de `amount-changes`, que espera a confirmação uma a uma; mudar `amount` muda o valor base, e os meses cobertos por uma mudança registrada ficam com o valor dela; a loja que saiu do rateio é cancelada; a loja nova ganha as contas); as pagas e as de meses passados ficam. Despesa encerrada: 409 `EXPENSE_ENDED`. Mudar `amount` ou `split_kind` exige mandar `splits` coerentes (422 `splits`), salvo para um critério automático (`faturamento`, `area`, `funcionarios`), que não leva `splits`: editar recalcula só as contas futuras sem pagamento, com a base de agora, e trocar de critério vale também para as que já existem. Critério automático por quem não vê todas as lojas: 403 `CRITERIO_SEM_LOJAS`. Em modelo automático `renew` não faz nada (`created` 0): a ocorrência seguinte nasce no acesso. Entrega 4b (C42, aditivo): `kind` não muda depois de criado (outro valor: 422 `kind`; o mesmo valor é aceito); no modelo `receber`, mandar `customer_id` ou `other_name` troca o devedor (o outro vira nulo) nas contas abertas, e as contas a receber mantêm a categoria da conta avulsa. O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`.",
        request: `{ "amount": 3200, "splits": [{ "establishment_id": "cl...", "value": 50 }, { "establishment_id": "cl...", "value": 50 }] }`,
        response: `200
{ "data": { "id": "cl...", "amount": 3200 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/fixed-expenses/:id/end",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Encerra a despesa (`ended_at`) e cancela as contas de meses depois do atual que não têm pagamento. Já encerrada: 409 `EXPENSE_ENDED`.",
        response: `200
{ "data": { "id": "cl...", "ended_at": "2026-11-05T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/fixed-expenses/:id/renew",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Estende as contas até 12 meses a partir do mês atual, sem duplicar (único por modelo, loja e mês). Nada é gerado sozinho: a tela oferece o botão quando faltam menos de 3 meses. `created` diz quantas contas nasceram. Encerrada: 409 `EXPENSE_ENDED`.",
        response: `200
{ "data": { "id": "cl...", "months_ahead": 12, "created": 4 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/fixed-expenses/:id/recalculate",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Divide de novo o valor do mês entre as lojas de hoje, com as bases de hoje (a loja que nasceu ou ganhou área ou funcionários no meio do mês entra). Só despesa de rateio automático (`faturamento`, `area`, `funcionarios`; outra: 422 `split_kind`) e mês corrente ou futuro (422 `month`). Mês em que alguma conta já foi paga é fechado: 409 `MES_FECHADO`, nada muda. As contas não pagas do mês ficam canceladas e nascem as novas. Registra `despesa.fixa.recalcular` no Histórico. Despesa fora da vista: 404; encerrada: 409 `EXPENSE_ENDED`.",
        request: `{ "month": "2026-11" }`,
        response: `200
{ "data": { "month": "2026-11", "parts": [{ "establishment_id": "cl...", "amount": 375 }, { "establishment_id": "cl...", "amount": 625 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/fixed-expenses/:id/amount-changes",
        auth: "Sessão · emporio:read · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Entrega 4b (C41): as mudanças de valor da despesa fixa, da mais antiga à mais nova, cada uma com as ocorrências que ela alcança (do mês dela até a próxima mudança). Cada ocorrência traz `current_amount`, `new_amount` (a parte da loja no mês com o valor vigente), `locked` (com baixa, parcial ou total: nunca muda, `locked_reason` \"já tem pagamento\") e `needs_apply` (aberta e com valor diferente do vigente). Despesa fora da vista: 404.",
        response: `200
{ "data": [{ "id": "cl...", "amount": 1200, "effective_from": "2026-12-01", "reason": "Reajuste do contrato", "occurrences": [{ "occurrence_id": "cl...", "financial_entry_id": "cl...", "establishment_id": "cl...", "establishment_name": "Loja Centro", "period": "2026-12", "due_date": "2026-12-28", "current_amount": 500, "new_amount": 600, "locked": false, "locked_reason": null, "needs_apply": true }] }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/fixed-expenses/:id/amount-changes",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Entrega 4b (C41): registra a mudança de valor da despesa fixa a partir de um mês. `effective_from` é `AAAA-MM` ou `AAAA-MM-01` (outro dia: 422 `effective_from`); já existir mudança no mesmo mês: 409 `AMOUNT_CHANGE_EXISTS` em `effective_from`; `amount` maior que zero (422 `amount`) e `reason` obrigatório (422 `reason`). Nenhuma conta muda aqui: a resposta traz a mudança e as ocorrências afetadas (as abertas com o valor atual e o novo, as com baixa com `locked: true`), e cada uma se confirma em `amount-changes/apply`. Os meses que ainda não nasceram (geração ao acessar e `renew`) já usam o valor vigente. Registra `despesa.fixa.valor` no Histórico. Encerrada: 409 `EXPENSE_ENDED`.",
        request: `{ "amount": 1200, "effective_from": "2026-12", "reason": "Reajuste do contrato" }`,
        response: `201
{ "data": { "change": { "id": "cl...", "amount": 1200, "effective_from": "2026-12-01", "reason": "Reajuste do contrato" }, "occurrences": [{ "occurrence_id": "cl...", "period": "2026-12", "current_amount": 500, "new_amount": 600, "locked": false, "needs_apply": true }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/fixed-expenses/:id/amount-changes/apply",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Entrega 4b (C41): aplica o valor vigente a UMA conta aberta da despesa, escolhida por `occurrence_id` ou por `financial_entry_id` (um dos dois; nenhum: 422 `occurrence_id`). O mesmo lançamento é atualizado no lugar, com a parte da loja no mês (`changed: true`); com o valor já aplicado responde 200 com `changed: false`, sem gravar nada. Conta com baixa (parcial ou total): 409 `OCCURRENCE_HAS_PAYMENT`; cancelada: 409 `OCCURRENCE_CANCELLED`; com pedido de aprovação pendente: 409 `CONTA_EM_APROVACAO`. Registra `despesa.fixa.valor_aplicar` no Histórico.",
        request: `{ "occurrence_id": "cl..." }`,
        response: `200
{ "data": { "occurrence_id": "cl...", "financial_entry_id": "cl...", "establishment_id": "cl...", "period": "2026-12", "previous_amount": 500, "amount": 600, "changed": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/payables",
        auth: "Sessão · emporio:read · Gestor nas lojas dele; Financeiro, Fiscal, Administrativo, Gerente geral e Dono em todas",
        description: "Contas a pagar do \"Vendeu, Pagou\" (`origin` `vendeu_pagou`), das despesas fixas (`despesa_fixa`), das compras (`compra`, com `purchase_id` e `supplier_name`, sem correção de valor), dos fretes (`frete`, com `sale_id` e `sale_number`) e avulsas (`avulsa`, com descrição própria em `name` e destinatário opcional em `supplier_name`), por vencimento. Filtros: `establishment_id`, `status` (`pending` por padrão, `paid`, `cancelled`, `archived` (as arquivadas, da mais recente para a mais antiga), `all`), `de` e `ate` (vencimento), `cost_center_id` (só as contas desse centro), `limit`. Cada conta traz `cost_center` (`{ id, code, name }` ou nulo). `can_correct` diz se ainda dá para corrigir o valor. Frente A: cada conta traz `supplier_id` (o fornecedor cadastrado da compra ou da avulsa; nulo sem fornecedor ou com `emporio_other_name`), e os lançamentos de `GET /api/v1/emporio/finance/payment-requests` também (em `entries`). Q597, Q610: `pure_manual` (a avulsa que se edita: sem nota, sem máquina e sem lançamento direto) e `created_by_user_id` (quem lançou; nulo na conta antiga) e `created_by_name` (o nome de quem lançou; na compra e na nota de mercadoria, de quem lançou a compra; ou nulo).",
        response: `200
{ "data": [{ "entry_id": "cl...", "origin": "vendeu_pagou", "name": "Comissão", "establishment_id": "cl...", "amount": 5, "paid_amount": 0, "open_amount": 5, "due_date": "2026-11-30", "status": "pending", "sale_id": "cl...", "can_correct": true, "created_by_name": "Ana" }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/payables/summary",
        auth: "Sessão · emporio:read · o mesmo alcance de `GET /payables` (Gestor, Financeiro, Fiscal, Administrativo, Gerente geral e Dono; com vínculo, só as lojas dele)",
        description: "A faixa de resumo do A pagar (frente A). Query: `establishment_id`, `de` e `ate` (AAAA-MM-DD; ausentes valem Este mês, de Brasília; inválidos ou `ate` antes de `de`: 422 no campo). `summary`: `overdue`, `due_today` e `upcoming` (`total` do aberto e `count` das contas pendentes com vencimento antes de, igual a e depois de hoje; `upcoming` inclui as sem vencimento e traz `undated_count`) e `paid` (`total`, `count` e `expected_pct`, o pago sobre pago mais o que vencia no período e segue aberto, inteiro, nulo sem previsto). `paid_items`: os pagamentos do período, do mais recente ao mais antigo, com `paid_on`, `entry_id`, `name`, `supplier_id`, `supplier_name`, `origin`, `source_label` (gaveta ou conta de onde saiu), `establishment_name` e `amount`. Conta cancelada fica fora. 2b-2 (aditivo): cada item traz `direct`, verdadeiro quando o título é um lançamento direto. Q592 a Q595: `quem` (nome do fornecedor ou pessoa, \"contém\", sem acento nem caixa; vazio ou ausente = sem filtro) e `cost_center_id` (subcentro) filtram `overdue`, `due_today`, `upcoming`, `paid` e `paid_items`. `due_from` e `due_to` (AAAA-MM-DD, período de vencimento, inclusivo; `due_from` depois de `due_to`: 422 em `due_from`, \"O início do período não pode ser depois do fim.\") filtram só `overdue`, `due_today` e `upcoming`, e com qualquer um deles a conta sem vencimento sai (`undated_count` 0). `supplier_id` (este fornecedor, exato) filtra SÓ `paid_items`; `summary` não muda. Cada item traz também `entry_amount` (o valor da conta, ao lado de `amount`, o que foi pago) e `payee_name` (o fornecedor ou o nome de Outros; nulo = sem destinatário), e o topo traz `paid_filtered_total` (a soma de `amount` das linhas filtradas, com o estorno negativo).",
        response: `200
{ "data": { "period": { "de": "2026-11-01", "ate": "2026-11-30" }, "summary": { "overdue": { "total": 0, "count": 0 }, "due_today": { "total": 220, "count": 1 }, "upcoming": { "total": 500, "count": 3, "undated_count": 1 }, "paid": { "total": 300, "count": 2, "expected_pct": 58 } }, "paid_items": [{ "id": "cl...", "paid_on": "2026-11-10", "entry_id": "cl...", "name": "Aluguel", "supplier_id": null, "supplier_name": null, "payee_name": "Imobiliária Central", "origin": "despesa_fixa", "source_label": "Conta principal", "establishment_name": "Loja Centro", "entry_amount": 600, "amount": 300 }], "paid_filtered_total": 300 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payables",
        auth: "Sessão · emporio:write · Gestor nas lojas vinculadas; Financeiro, Fiscal, Administrativo, Gerente geral e Dono nas lojas acessíveis",
        description: "Cria conta avulsa (`origin: avulsa`), sem alterar o Resultado da Loja. Exige loja, descrição (até 200 caracteres), valor positivo, vencimento, status `pending` ou `paid` e `cost_center_id` (folha ativa de despesa; sem ele, 422 `cost_center_id` \"Escolha o centro de custo.\"; nó com subcentros: 409 `NOT_A_LEAF`; inativo: 409 `COST_CENTER_INACTIVE`; centro de receita: 409 `TYPE_MISMATCH`, todas em `cost_center_id`). A `category` segue \"Conta avulsa\". Destinatário obrigatório (C160): `emporio_supplier_id` ou `emporio_other_name` (nome de Outros), um dos dois e nunca os dois; sem nenhum, 422 `emporio_supplier_id` com \"Escolha para quem é a conta: um fornecedor ou o nome de quem recebe.\"; fornecedor arquivado, 422 `VALIDATION_ERROR` em `emporio_supplier_id` (\"Esse fornecedor está arquivado: desarquive em Fornecedores.\"), e id inexistente, 404. Para mudar depois, `PATCH /emporio/payables/:id/payee`. Para paga, exige `paid_at` e `from` com `establishment_id` (gaveta da própria loja, com turno aberto; `cash_register_id` opcional) ou `bank_account_id` acessível. Saldo insuficiente recusa a criação inteira: da gaveta, 409 `INSUFFICIENT_CASH`; de conta bancária (Q402, Entrega 2a), 409 `SALDO_NEGATIVO_CONFIRMAR` em `from` com `saldo_atual` e `saldo_resultante` em `error.details`, e reenviar com `confirmar_saldo_negativo: true` grava a conta paga e deixa a conta bancária negativa. A alçada pode manter a conta pendente e criar pedido de pagamento: confira `payment.waiting_approval`. Pendente recusa origem e data de pagamento. Recusas indicam `error.field`; loja ou fornecedor fora do alcance não são expostos. Datas são strings ISO8601. O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`. Fiscal e Administrativo só criam `pending`: `paid` é 403 `FORBIDDEN` em `status`, \"Quem dá entrada não paga. Lance a conta como pendente.\" Conta `pending` lançada por quem não mexe no dinheiro avisa o Financeiro por push ou WhatsApp.",
        request: `{ "establishment_id": "cl...", "description": "Conserto da porta", "amount": 150, "due_date": "2026-11-30", "status": "pending", "emporio_other_name": "Eletricista", "cost_center_id": "cl..." }`,
        response: `201
{ "data": { "entry": { "entry_id": "cl...", "origin": "avulsa", "name": "Conserto da porta", "supplier_name": "Eletricista", "establishment_id": "cl...", "amount": 150, "paid_amount": 0, "open_amount": 150, "due_date": "2026-11-30", "status": "pending", "can_correct": true }, "payment": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/payables/:id",
        auth: "Sessão · emporio:write · Gestor da loja (descrição e valor), Financeiro, Gerente geral e Dono; Fiscal e Administrativo só na conta que lançaram",
        description: "Corrige o valor real de uma conta pendente sem pagamento (o `amount` da despesa da venda acompanha). Conta já paga: 409 `ENTRY_PAID` em `amount`; conta arquivada: 409 `ENTRY_CANCELED`, em qualquer campo; valor inválido: 422 `amount`; conta que não é do Empório: 404. Conta que compõe o custo de máquina usada já vendida: 409 `ENTRY_IN_SOLD_MACHINE` em `amount`. Q597 a Q600: todos os campos são opcionais (`amount`, `description`, `supplier_id`, `other_name`, `cost_center_id`, `due_date`). Só com `amount`, corrige o valor como acima, em qualquer origem menos compra. Com qualquer outro campo, edita a conta avulsa pura (`pure_manual`): só o que mudou é gravado, tudo ou nada, com uma linha `conta.editada` no Histórico. Para trocar o destinatário mande `supplier_id` OU `other_name`. Vencimento, subcentro e destinatário pedem Financeiro, Gerente geral ou Dono (403 `FORBIDDEN` no campo). Conta de nota, compra, frete, despesa fixa, Vendeu, Pagou, máquina ou lançamento direto: 422 `NOT_EDITABLE`, \"Esta conta se corrige na origem: a nota, a compra, a máquina ou a despesa fixa.\" Valor, vencimento e subcentro seguem as regras de corrigir, adiar e reclassificar (`ENTRY_PAID`, `ENTRY_CANCELED`, `NOT_PENDING`, `PERIODO_FECHADO`, `CONTA_EM_APROVACAO`). Fiscal ou Administrativo em conta de outra pessoa ou com pagamento: 403, \"Você só edita a conta que lançou e que ainda não tem pagamento.\"",
        request: `{ "amount": 4.5 }`,
        response: `200
{ "data": { "entry_id": "cl...", "amount": 4.5, "can_correct": true }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/payables/:id/due-date",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (o Gestor da loja recebe 403)",
        description: "Adia o vencimento de uma conta pendente (`due_date`, AAAA-MM-DD). Conta que não está pendente: 422 `NOT_PENDING` em `due_date`; data inválida: 422 `due_date`; conta que não é do Empório: 404.",
        request: `{ "due_date": "2026-12-10" }`,
        response: `200
{ "data": { "entry_id": "cl...", "origin": "compra", "due_date": "2026-12-10", "status": "pending" }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/entries/:id/expected-on",
        auth: "Sessão · emporio:write · Gestor da loja, Financeiro, Gerente geral e Dono (o Vendedor recebe 403)",
        description: "Prevê (ou limpa, com `expected_on: null`) a liquidação de um título aberto do Empório: fiado, parcela de acordo, conta a receber avulsa ou conta a pagar (RF-FIN-031, C19, C20). Só o fluxo projetado usa a previsão: o vencimento não muda. `reason` é obrigatório, inclusive ao limpar (422 `reason`) e vai só para o Histórico (`titulo.prever`, com antes e depois). Data antes de hoje ou inválida: 422 `expected_on`. Título pago, cancelado ou lançamento direto: 422 `NOT_PENDING` em `entry_id`; título que não é do Empório ou de loja fora do alcance: 404. No fluxo projetado, o título cuja data (previsão ou vencimento) já passou vai para `overdue` (`receivables`, `payables`, `count`), fora das semanas e do saldo.",
        request: `{ "expected_on": "2026-12-15", "reason": "Cliente combinou o pagamento" }`,
        response: `200
{ "data": { "entry_id": "cl...", "expected_on": "2026-12-15" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payables/:id/cancel",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (o Gestor da loja recebe 403); Fiscal e Administrativo só na avulsa que lançaram",
        description: "Arquivar a conta (o antigo Cancelar): conta sem pagamento, com `reason` (422 `reason` se vazio). A conta fica `cancelled` com a marca de arquivada (`archived_at` e `archive_reason` na view) e a nota `Arquivada: <motivo>`; dá para trazer de volta por `POST /payables/:id/unarchive`. Conta com pagamento registrado: 422 `ENTRY_HAS_PAYMENTS`; já cancelada: 409 `ENTRY_CANCELED`; conta que não é do Empório: 404. Nada é apagado. Grava no Histórico (`despesa.cancelar`, \"Conta arquivada\"). Conta que compõe o custo de máquina usada já vendida: 409 `ENTRY_IN_SOLD_MACHINE` em `entry_id`. Fiscal ou Administrativo em conta de outra pessoa ou com pagamento: 403 em `entry_id`, \"Você só arquiva a conta que lançou e que ainda não tem pagamento.\"",
        request: `{ "reason": "Compra lançada em duplicidade" }`,
        response: `200
{ "data": { "entry_id": "cl...", "origin": "compra", "status": "cancelled", "archived_at": "2026-12-08T15:00:00.000Z", "archive_reason": "Compra lançada em duplicidade" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payables/:id/unarchive",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (o Gestor da loja recebe 403)",
        description: "Traz de volta a conta arquivada, sem corpo e sem motivo: volta a `pending`, sem a marca, com a nota `Voltou do arquivo.`. Conta sem a marca de arquivada (inclui a cancelada pelo sistema, por venda ou compra cancelada ou por \"Recalcular este mês\"): 422 `ENTRY_NOT_ARCHIVED`. Conta de compra com a compra cancelada: 422 `PURCHASE_CANCELED`; frete ou Vendeu, Pagou com a venda cancelada: 422 `SALE_CANCELED`. Mês fechado: a mesma recusa do arquivar. Conta de outro tenant ou fora do alcance: 404. Grava no Histórico (`despesa.desarquivar`). A lista das arquivadas é `GET /payables?status=archived`, da mais recente para a mais antiga. Conta que compõe o custo de máquina usada já vendida: 409 `ENTRY_IN_SOLD_MACHINE` em `entry_id`.",
        response: `200
{ "data": { "entry_id": "cl...", "origin": "avulsa", "status": "pending", "archived_at": null, "archive_reason": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/payables/:id/cost-center",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Muda o subcentro de um lançamento do Empório (despesa ou receita; a `category` não muda). Exige folha ativa do mesmo tipo do lançamento: sem `cost_center_id` ou inexistente, 422; com subcentros, 409 `NOT_A_LEAF`; inativo, 409 `COST_CENTER_INACTIVE`; tipo errado, 409 `TYPE_MISMATCH` (todas em `cost_center_id`). Lançamento que não é do Empório ou de outra conta: 404. Grava no Histórico (`lancamento.reclassificar`). O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`. Conta ligada a uma máquina usada: 409 `ENTRY_IN_MACHINE` em `cost_center_id` (desfaça na ficha antes).",
        request: `{ "cost_center_id": "cl..." }`,
        response: `200
{ "data": { "id": "cl...", "cost_center": { "id": "cl...", "code": 15, "code_label": null, "name": "Aluguel" } }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/payables/:id/classification-override",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Exceção individual na classificação de uma despesa (o padrão do subcentro não muda). Cada chamada regrava `behavior` (`fixo`/`variavel`), `nature` (`operacional`/`financeira`/`tributaria_resultado`), `recurring` e `cash`; o que não vem fica nulo e herda do subcentro. `reason` é obrigatório (422 `reason`), e ao menos um dos quatro precisa vir (422 `behavior`). Guarda quem abriu a exceção e quando (`by_user_id`, `at`). `{ \"limpar\": true }` volta ao padrão (sem `reason`). Receita: 409 `TYPE_MISMATCH` em `entry_id`. Grava no Histórico (`lancamento.excecao`, `lancamento.excecao_limpar`).",
        request: `{ "behavior": "variavel", "recurring": false, "reason": "Pico de safra, não se repete" }`,
        response: `200
{ "data": { "id": "cl...", "behavior": "variavel", "nature": null, "recurring": false, "cash": null, "reason": "Pico de safra, não se repete", "by_user_id": "cl...", "at": "2026-11-30T15:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/inicio",
        auth: "Sessão · emporio:read · todo papel do Empório, menos o Caixa (403 `FORBIDDEN`)",
        description: "O Início do Meu Empório, só leitura e nada gravado. `avisos`: o que precisa de ação, na ordem `estoque_baixo` (um por loja), `orcamento_vencendo` (em aberto com validade de hoje até hoje mais 3 dias), `caixa_de_ontem` (um por turno aberto antes de hoje, em São Paulo), `fiado_vencido`, `pagar_hoje`, `aprovacao_pendente`, `boleto_cheque_vencido` e `conferir_banco`. Cada aviso traz `chave`, `coluna` (`gestor` ou `dinheiro`), `quantidade`, `valor` (nulo quando não se aplica), `texto`, `href` e `acao` (o rótulo do link). Aviso com quantidade zero não entra. A coluna `gestor` vale para o Dono, o Gerente geral e o Gestor (só das lojas dele); a `dinheiro`, para o Financeiro, o Gerente geral e o Dono; o Vendedor não recebe aviso. `numeros`: `vendas_hoje` (`total`, `quantidade`), `vendas_mes` (`total` e `variacao_pct`, o mês até hoje contra o mesmo trecho do mês anterior; nulo com o anterior em zero), e, só para quem tem a coluna `dinheiro`, `entra_hoje` (`total`, `detalhe`) e `sai_hoje` (`total`, `quantidade`), no sentido da aba Hoje do Financeiro; sem ela, os dois vêm nulos. Tudo conta só as lojas que a pessoa alcança. Aditivo (onda 6): `?establishment_id=<id>` restringe avisos e números a essa loja; fora do alcance ou de outra conta: 404 `NOT_FOUND` em `establishment_id`. O Fiscal e o Administrativo também não recebem aviso.",
        response: `200
{ "data": { "avisos": [{ "chave": "estoque_baixo", "coluna": "gestor", "quantidade": 3, "valor": null, "texto": "3 produtos para repor em Loja Centro", "href": "/emporio/estoque?loja=cl...", "acao": "Ver" }], "numeros": { "vendas_hoje": { "total": 1250.5, "quantidade": 8 }, "vendas_mes": { "total": 18400, "variacao_pct": 12 }, "entra_hoje": { "total": 320, "detalhe": "fiado R$ 320,00" }, "sai_hoje": { "total": 220, "quantidade": 1 } } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/loja-do-topo",
        auth: "Sessão · emporio:read · todo papel do Empório, o Caixa inclusive",
        description: "Troca a loja do seletor \"Loja\" do topo do Meu Empório. É preferência de sessão, não escrita de negócio: grava o cookie `tibe_emporio_loja` (um ano) na resposta, e `null` (\"Todas\") apaga o cookie. Loja fora do alcance de quem pede, arquivada ou de outra conta: 404 `NOT_FOUND` em `establishment_id`, sem cookie. Corpo inválido: 422.",
        request: `{ "establishment_id": "cl..." }`,
        response: `200
{ "data": { "establishment_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/today",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "A tela \"Hoje\" do dinheiro, de todas as lojas (filtro `establishment_id` opcional). `positions`: saldo por gaveta, gerência e conta, com `total_balance` (desde 08/12/2026, C171, aditivo: cada posição traz `balance_with_scheduled`, o saldo mais os movimentos de data futura e as parcelas de cartão que ainda vão cair, só nas contas bancárias; `null` na gaveta e na gerência); `payables_due`: contas a pagar vencidas ou que vencem hoje (`count`, `total`, `items`); `receivables_due`: fiado, cheques, boletos e cartões que vencem hoje (`count` e `total` de cada; a parcela de cartão já conferida não entra); `overdue_fiado`: clientes com fiado vencido e o total, contando também o devedor sem cadastro com conta a receber avulsa vencida (um por nome digitado; não entra em `receivables_due.fiado`); `pending_approvals` (desde 08/11/2026): pedidos de pagamento esperando aprovação (`count`, `total`); `unreconciled`: linhas de conta (movimentos e parcelas de cartão já devidas) sem carimbo nos últimos 30 dias (`count`, `total`); `cards_to_confirm` (frente B): parcelas de cartão que já caíram e estão a conferir, dentro do prazo (`count`, `total`); `cards_overdue`: as atrasadas, que passaram 1 dia útil sem conferência (`count`, `total`); `checks_to_complete` (frente C): cheques \"A completar\" (recebidos, com número, banco ou bom para faltando) das lojas visíveis ou da do filtro (`count`, `total`); o cheque sem `good_for` não entra em `receivables_due.checks`. Tudo calculado na leitura. Entrega 4a (C29, aditivo): `company_id` opcional recorta TODO número às lojas e contas da empresa (posições, a pagar, fiado, cheques, boletos, cartões, pedidos de aprovação e linhas sem carimbo), cruzado com o alcance do papel; empresa que não existe ou é de outra conta de cliente: 404 em `company_id`; loja de outra empresa com `establishment_id`: 404. Empresa arquivada ainda filtra. Sem `company_id` o resultado é o de sempre. O pedido de aprovação só com cheque não tem origem e fica fora do recorte de empresa. Com `establishment_id` (Q697), das contas bancárias entram só as que aparecem na loja (as de todas as lojas e as marcadas para ela).",
        response: `200
{ "data": { "positions": [{ "kind": "conta", "id": "cl...", "name": "Conta principal", "establishment_id": null, "balance": 5000, "balance_with_scheduled": 4950 }], "total_balance": 5000, "payables_due": { "count": 1, "total": 220, "items": [] }, "receivables_due": { "fiado": { "count": 1, "total": 80 }, "checks": { "count": 0, "total": 0 }, "cards": { "count": 1, "total": 95.5 } }, "overdue_fiado": { "customers": 1, "total": 80 }, "pending_approvals": { "count": 1, "total": 4911.55 }, "unreconciled": { "count": 3, "total": 740.5 } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/receivables",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Tudo o que está a receber, de todas as lojas (filtro `establishment_id` opcional): `fiado` por cliente, `checks` em carteira e `cards` (parcelas de cartão não canceladas com `effective_on` de hoje em diante, ordenadas por ela; `effective_on` e `effective_net` são a data e o líquido de fato, e `expected_on` e `net_amount` o previsto, que só diferem numa parcela antecipada, com `anticipated` verdadeiro; `received` só é verdadeiro para as de hoje). Frente A (17/11/2026): aceita `de` e `ate` (AAAA-MM-DD, inclusivos; ausentes valem Este mês, de Brasília; data inválida ou `ate` antes de `de`: 422 no campo) e devolve também `boletos`, `period` (`de` e `ate` usados), `summary` e `received_items`. `summary`: `overdue`, `due_today` e `upcoming` (cada um com `total` e `count`: fiado aberto, cheques em carteira e boletos abertos com data antes de, igual a e depois de hoje, mais as parcelas de cartão de hoje e futuras; no fiado a contagem é de clientes e o valor é o aberto de cada lançamento) e `received` (`total`, `count` e `expected_pct`, o recebido sobre recebido mais o que vencia no período e segue em aberto, inteiro, nulo sem previsto). `received_items` é o recebido no período, do mais recente ao mais antigo: fiado recebido, cheque compensado (`cleared_at` no dia de Brasília), boleto pago e parcela de cartão caída até hoje; o dinheiro e o PIX do ato da venda ficam fora, e venda cancelada também. Cada item: `kind` (`fiado`, `cheque`, `boleto`, `cartao`), `occurred_on`, `customer_id`, `customer_name`, `sale_id`, `sale_number`, `establishment_id`, `establishment_name`, `amount` e, no cheque, `check_status`. Cada cartão ganha `sale_number`, `customer_id` e `customer_name` (nulos sem cliente), e cada cliente do fiado `due_today_amount` e `upcoming_amount` (ao lado do `overdue_amount`). Quem vê só uma loja soma só a dela. Frente B (17/11/2026, conferir o cartão): `cards` passa a trazer também as parcelas passadas ainda não conferidas e as conferidas com `effective_on` nos últimos 7 dias, para o desfazer (venda cancelada fica fora; as conferidas não entram em soma nenhuma), e cada uma ganha `status` (`prevista`, `a_conferir`, `atrasada` ou `conferida`), `confirmed_net` (o que caiu de fato; nulo sem conferência) e `adjustment` (a diferença com sinal; nula sem conferência, 0 se conferida sem diferença) e `conferida_pela_antecipacao` (verdadeiro quando a parcela foi conferida por uma antecipação pontual ativa; aí o desfazer da conferência é recusado, Q377). Atrasada: hoje é depois de 1 dia útil após o `effective_on` (feriados nacionais), sem conferência. `summary.overdue` soma também as parcelas atrasadas. Documento Mestre 2b-2 (campo novo e aditivo): `manual_titles` lista os títulos ABERTOS da conta a receber manual (`POST /receivables`), com `entry_id`, `establishment_id`, `customer_id` e `customer_name` (nulos no devedor \"outro\"), `other_name` (o nome livre; nulo quando há cliente), `description`, `installment_no`, `installments` (quantas parcelas o grupo tem), `group_id`, `document`, `due_date`, `amount`, `open` (o aberto pela soma das baixas) e `overdue`. O de cliente aparece também em `fiado` (que segue sendo a lista por cliente); o de devedor \"outro\" aparece SÓ em `manual_titles`, nunca em `fiado`, ficha ou limite, e entra no `summary` por título (faixas e previsto). Recebe-se pelo `entry_id` em `POST /receivables/receive` ou `POST /settlements`, com `linhas` sem `customer_id`. 2b-2 (aditivo): `fiado[].entries[]` e `manual_titles[]` trazem `expected_on` (AAAA-MM-DD ou nulo). `received_items` lista também a ENTRADA de lançamento direto (`direct: true` e `entry_id` do título, para estornar; o estornado sai da lista), que fica fora de `summary.received.total`, `count` e `expected_pct` e vem à parte em `summary.received.direct` (`total` e `count`). C163 (aditivo): query `quem` (nome do cliente ou de Outros, \"contém\", sem acento nem caixa; vazio ou ausente = sem filtro) e `customer_id` (este cliente, exato) filtram SÓ `received_items`; `summary` não muda. Cada item traz também `entry_amount` (o valor original do que foi recebido; onde não há conta distinta, é o próprio `amount`) e o topo traz `received_filtered_total` (a soma de `amount` das linhas filtradas). O fiado de devedor \"Outros\" passa a vir com `customer_name` preenchido (e `customer_id` nulo).",
        response: `200
{ "data": { "period": { "de": "2026-11-01", "ate": "2026-11-30" }, "manual_titles": [], "summary": { "overdue": { "total": 80, "count": 1 }, "due_today": { "total": 95.5, "count": 1 }, "upcoming": { "total": 0, "count": 0 }, "received": { "total": 120, "count": 2, "expected_pct": 60 } }, "received_items": [{ "id": "cl...", "kind": "fiado", "occurred_on": "2026-11-10", "customer_id": "cl...", "customer_name": "Zé da Silva", "sale_id": "cl...", "sale_number": 12, "establishment_id": "cl...", "establishment_name": "Loja Centro", "amount": 120 }], "fiado": [], "checks": [], "boletos": [], "cards": [{ "id": "cl...", "sale_id": "cl...", "sale_number": 12, "customer_id": "cl...", "customer_name": "Zé da Silva", "establishment_id": "cl...", "establishment_name": "Loja Centro", "bank_account_id": "cl...", "bank_account_name": "Conta principal", "installment": 1, "installments": 2, "gross_amount": 100, "net_amount": 97.5, "fee_amount": 2.5, "expected_on": "2026-11-08", "effective_on": "2026-11-08", "effective_net": 97.5, "anticipated": false, "received": false, "acquirer_id": "cl...", "acquirer_name": "Stone", "brand": "visa_master" }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/collections",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "A lista de cobrança do fiado vencido, do cliente mais atrasado ao menos. Query: `establishment_id` (opcional; fora do alcance: 404) e `faixa` (`1-15`, `16-30`, `31-60` ou `60+`, pelos dias do vencido mais antigo do cliente; outra: 422 em `faixa`). `message_template` é o modelo que vale (o da conta ou o padrão). Cada cliente traz o `overdue_total`, os `oldest_days`, o vencido por loja em `stores`, o `message` já preenchido e `whatsapp_url` (`https://wa.me/...` com o texto; `null` quando o cadastro não tem um telefone que sirva, e `phone_whatsapp` também). `last_charged_at` vem do `POST /api/v1/emporio/customers/:id/collections`. O Tibé não envia a mensagem: o link abre o WhatsApp do aparelho de quem cobra.",
        response: `200
{ "data": { "message_template": "Olá, {nome}! Aqui é da {loja}. Consta um fiado de {valor} vencido há {dias}. Pode nos ajudar a acertar? Obrigado!", "customers": [{ "customer_id": "cl...", "customer_name": "Zé da Silva", "phone": "34 99876-1234", "phone_whatsapp": "5534998761234", "whatsapp_url": "https://wa.me/5534998761234?text=Ol%C3%A1...", "message": "Olá, Zé da Silva! Aqui é da Loja Centro. Consta um fiado de R$ 320,00 vencido há 20 dias. Pode nos ajudar a acertar? Obrigado!", "overdue_total": 320, "oldest_days": 20, "stores": [{ "establishment_id": "cl...", "establishment_name": "Loja Centro", "overdue": 320 }], "last_charged_at": null }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/statement",
        auth: "Sessão · emporio:read · conta: Gestor da loja, Financeiro, Gerente geral e Dono; gaveta: quem vende na loja (Caixa incluído) e o Financeiro; gerência: Gestor da loja e o Financeiro (os outros papéis: 403; Gerente geral e Dono passam em todos); Fiscal e Administrativo: 403",
        description: "Extrato de um lugar no período. Query: `kind` (`conta`, `gaveta` ou `gerencia`; padrão `conta`), `id` (a conta, ou a loja para gaveta e gerência; `bank_account_id` segue valendo como sinônimo de `kind=conta&id=`), `de` e `ate` (AAAA-MM-DD, inclusivos, até 92 dias; 422 no campo que falhar, inclusive data que não existe, como 2026-02-31). Devolve `place` (`kind`, `id`, `name`), `account` (só na conta; nulo nos outros), o saldo de abertura, as linhas (movimentos do lugar e, na conta, as parcelas de cartão do período, com `kind` `movimento` ou `cartao`) e o saldo de fechamento, pela mesma soma da posição do `finance/today`. Desde 08/11/2026 (Q226): `apenas_sem_carimbo=1` deixa só as linhas de conta sem carimbo; cada linha traz `reconciled_at` e `reconciled_by` (nulos sem carimbo, e sempre nulos em gaveta e gerência, que não se carimbam); `unreconciled_count` e `unreconciled_total` (soma dos valores absolutos) contam as linhas de conta sem carimbo no período, antes do filtro. Frente A: cada linha traz também `sale_id` e `customer_id` (nulos sem venda), para os links. Conta ou loja de outra conta de cliente: 404. Data da baixa (Q370): o saldo da conta só soma movimento com data até hoje (Brasília); o movimento com data depois de hoje vem em `scheduled` (só na conta; lista vazia nos outros lugares), em ordem de data, fora de `lines` e do saldo corrido, e entra no saldo sozinho quando o dia chega. Desde 08/12/2026 (C171, aditivo): na conta, `balance_with_scheduled` (o saldo de hoje mais TODOS os agendados, movimentos e parcelas de cartão futuras, sem teto de data e independente do período) e `scheduled_card` (as parcelas de cartão futuras dentro do período, uma linha por dia: `date`, `count` e `amount`, a soma do valor líquido); na gaveta e na gerência, `null` e lista vazia. Desde 14/12/2026 (Q480, aditivo): cada linha de `lines` traz `running_balance` (o saldo do lugar depois dela, a partir de `opening_balance`, calculado sobre o extrato inteiro e por isso igual com `apenas_sem_carimbo` ou `origem_carimbo` ligados); na conta, `projected` (vazio quando `ate` é antes de hoje, na gaveta e na gerência) lista os agendados em ordem, a partir de `closing_balance`: `{ kind: \"movimento\", line, running_balance }`, `{ kind: \"cartao\", date, count, amount, running_balance }` (as parcelas do dia) e, por último, `{ kind: \"depois\", after, count, amount, running_balance }` quando há agendado depois do fim do período (`amount` líquido com sinal; `after` é o último dia do período). O `running_balance` da última linha de `projected` é igual a `balance_with_scheduled`; `scheduled` e `scheduled_card` não mudam. Entrega 4a (C29, aditivo): `company_id` opcional; conta ou loja que não é da empresa (ou empresa que não existe): 404. Entrega 4a (C30, C31, aditivo): `places=conta:ID,gaveta:ID,gerencia:ID` (de 1 a 10 lugares, separados por vírgula ou em vários `places`; sem repetir; formato errado, repetido ou mais de 10: 422 `places`; lugar fora da empresa ou inexistente: 404) devolve o extrato CONSOLIDADO no lugar do formato acima: `places` (`kind`, `id`, `name`), `opening_balance` (a soma dos lugares), `lines` mescladas por data e hora, `closing_balance`, `totals` (`inflow_external`, `outflow_external` e `internal`) e `scheduled` (só dos lugares que são conta). Desde 14/12/2026 (Q480, aditivo): `projected` (os agendados das contas em ordem, com o saldo do conjunto corrido a partir de `closing_balance`; mesmas três formas do extrato de um lugar, com `place` no movimento e no cartão; vazio quando `ate` é antes de hoje) e `balance_with_scheduled` (o último saldo de `projected`, ou `closing_balance` sem agendados; `null` quando `ate` é antes de hoje ou não há conta entre os lugares). Cada linha traz as do formato acima mais `place`, `counterparty` (`{ kind: cliente ou fornecedor, id, name }`: o cliente da venda ou do fiado, ou o fornecedor da despesa paga; nulo sem ele), `internal`, `running_balance` (o saldo do conjunto depois da linha) e `negative_balance` (`running_balance` abaixo de zero). Uma transferência com as DUAS pontas entre os lugares escolhidos aparece nas duas, com `internal: true`, fora de `inflow_external` e `outflow_external`, e soma uma vez em `totals.internal`; transferência para um lugar fora do extrato é entrada ou saída externa. O carimbo de conciliação só aparece: carimbar segue no extrato de um lugar. Com um lugar só os números são os do formato acima. Entrega 5 (C49, aditivo): `origem_carimbo` (`manual`, `ofx` ou `sem`; outro valor: 422 `origem_carimbo`) filtra as linhas pela origem do carimbo, no extrato de um lugar e no consolidado; os saldos, os totais e o `running_balance` seguem os do extrato inteiro. Cada linha traz `reconciled_source` (`manual`, `ofx` ou nulo sem carimbo; o carimbo antigo, sem origem gravada, sai `manual`). `format=csv` baixa a planilha (Data, Lugar, Descrição, Contraparte, Entrada, Saída, Saldo corrido, Interna, e no fim os totais e os saldos), de `places` ou do lugar de `kind` e `id`.",
        response: `200
{ "data": { "place": { "kind": "conta", "id": "cl...", "name": "Conta principal" }, "account": { "id": "cl...", "name": "Conta principal", "bank": null }, "opening_balance": 5000, "lines": [{ "kind": "movimento", "id": "cl...", "occurred_on": "2026-11-05", "direction": "saida", "amount": 220, "origin": "pagamento_compra", "establishment_id": null, "establishment_name": null, "description": "Pagamento de compra", "reconciled_at": null, "reconciled_by": null, "running_balance": 4780 }], "scheduled": [], "balance_with_scheduled": 4830, "scheduled_card": [{ "date": "2026-11-10", "count": 1, "amount": 50 }], "projected": [{ "kind": "cartao", "date": "2026-11-10", "count": 1, "amount": 50, "running_balance": 4830 }], "closing_balance": 4780, "unreconciled_count": 1, "unreconciled_total": 220 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/statement/reconcile",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Carimba uma linha do extrato da conta: o selo de que ela foi conferida com o extrato do banco (Q226). `kind` (`movimento` ou `cartao`) e `id` da linha (422 no campo que faltar). Só a linha de conta tem carimbo: movimento de gaveta ou de gerência é 422 `LINHA_NAO_E_DE_CONTA`; já carimbada: 409 `JA_CARIMBADO`; linha inexistente ou de outra conta de cliente: 404. Entra no Histórico como `conciliacao.carimbar`. Entrega 5 (C49, aditivo): o carimbo grava a origem `manual`. LOTE: em vez de `kind` e `id`, envie `{ ids: [...] }` (de 1 a 200 linhas de movimento de conta, sem repetir; vazio, repetido ou mais de 200: 422 `ids`; `kind` diferente de `movimento` junto de `ids`: 422 `kind`, porque a parcela de cartão se confere pela conferência de cartão). Numa transação só: se UMA linha não vale, o lote inteiro é recusado e nada é gravado, com `error.details.id` dizendo qual (404 `NOT_FOUND`, 422 `LINHA_NAO_E_DE_CONTA`, 409 `JA_CARIMBADO`, sempre em `ids`). Resposta do lote: `{ count, ids, reconciled_at }`. Histórico: UM registro `conciliacao.carimbar_lote` com a contagem.",
        request: `{ "kind": "movimento", "id": "cl..." }`,
        response: `200
{ "data": { "kind": "movimento", "id": "cl...", "reconciled_at": "2026-11-08T14:00:00.000Z", "reconciled_by": "Patrícia" }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/finance/statement/reconcile",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Tira o carimbo de uma linha da conta, com o mesmo corpo do POST (`kind` e `id`). Linha sem carimbo: 409 `SEM_CARIMBO`; inexistente ou de outra conta de cliente: 404. Entra no Histórico como `conciliacao.descarimbar`. Entrega 5 (C49, aditivo): também aceita `{ ids: [...] }` (lote de até 200 linhas de movimento, mesmas regras do POST, numa transação): sem carimbo: 409 `SEM_CARIMBO`; movimento casado com uma linha do extrato do banco: 409 `CASADA_NO_EXTRATO` (o par se desfaz na conciliação); em qualquer recusa o lote inteiro fica como estava, com `error.details.id`. Resposta do lote: `{ count, ids }`; Histórico: `conciliacao.descarimbar_lote`. Na linha de cartão (frente B), carimbar é conferir a parcela (o POST aceita `received_amount`, padrão o previsto) e tirar o carimbo é desfazer a conferência, com os mesmos códigos de `card-receivables/:id/confirm` e `unconfirm`.",
        request: `{ "kind": "movimento", "id": "cl..." }`,
        response: `200
{ "data": { "kind": "movimento", "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/finance/statement/movements/:id",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Corrige o dia em que o PIX ou a transferência de uma venda caiu na conta (Q372), inclusive a linha que foi agendada por engano e volta para o passado, quando o dinheiro caiu em outro dia que não o da venda. `occurred_on` (AAAA-MM-DD, de hoje menos 31 a hoje mais 31 dias em Brasília; 422 em `occurred_on` fora da janela). Hoje grava o instante da correção; outro dia grava o meio-dia de Brasília, e data futura passa a `scheduled` do extrato. Só a linha de conta com origem de venda: fiado, boleto, cheque, despesa, compra, transferência entre contas e gaveta são 422 `LINHA_NAO_CORRIGIVEL`; linha carimbada: 409 `JA_CARIMBADA` (tire o carimbo antes); inexistente ou de outra conta de cliente: 404. Devolve a linha no formato de `lines` do extrato. Entra no Histórico como `financeiro.data_corrigida`.",
        request: `{ "occurred_on": "2026-11-18" }`,
        response: `200
{ "data": { "kind": "movimento", "id": "cl...", "occurred_on": "2026-11-18", "direction": "entrada", "amount": 50, "origin": "venda", "sale_number": 412, "description": "Venda", "reconciled_at": null, "reconciled_by": null }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/card-receivables/:id/confirm",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Confere uma parcela de cartão (frente B, Q349): informa o que caiu de fato. `received_amount` (zero ou mais) e `notes` (opcional, até 500 caracteres); 422 no campo que falhar. A diferença para o `effective_net` vira um movimento `ajuste_cartao` na conta da parcela (saída se caiu menos, entrada se caiu mais), que entra no saldo, no extrato (\"Ajuste da conferência do cartão\") e no `card_cost.adjustments` do Resultado. Parcela que ainda não caiu: 422 em `id`; já conferida: 409 `JA_CONFERIDA`; venda cancelada: 409 `VENDA_CANCELADA`; inexistente ou de outra conta de cliente: 404. Devolve a parcela com `status`, `confirmed_net`, `adjustment`, `reconciled_at`, `reconciled_by` e `conferida_pela_antecipacao` (verdadeiro quando a parcela foi conferida por uma antecipação pontual ativa; aí o desfazer da conferência é recusado). Entra no Histórico como `cartao.conferir`.",
        request: `{ "received_amount": 94.5, "notes": "Stone pagou menos" }`,
        response: `200
{ "data": { "id": "cl...", "installment": 1, "installments": 2, "effective_net": 97.5, "status": "conferida", "confirmed_net": 94.5, "adjustment": -3, "reconciled_at": "2026-11-17T14:00:00.000Z", "reconciled_by": "Patrícia", "conferida_pela_antecipacao": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/card-receivables/confirm-day",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Confere o dia (frente B, Q350): as parcelas não conferidas de uma conta, uma adquirente e uma data. `bank_account_id`, `acquirer_id`, `effective_on` (AAAA-MM-DD, hoje ou antes), `received_total` (o total que caiu, zero ou mais), `establishment_id` (opcional: só as parcelas daquela loja, como a tela filtrada mostra; sem ele, todas as lojas que quem confere vê) e `notes` (opcional); 422 no campo que falhar, 404 para conta, adquirente ou loja que não existe. A diferença do dia se reparte pelas parcelas na proporção do `effective_net`, em centavos, com a sobra na maior, e a soma dos ajustes é exatamente a diferença. Recorte sem parcela a conferir (ou já conferido por outra pessoa): 409 `SEM_PARCELA_A_CONFERIR`. Devolve `receivables` (as parcelas conferidas, no formato de `cards`), `adjustments` (`receivable_id` e `amount` com sinal, só as parcelas com diferença), `expected_total`, `received_total` e `difference`. Entra no Histórico como `cartao.conferir_dia`.",
        request: `{ "bank_account_id": "cl...", "acquirer_id": "cl...", "effective_on": "2026-11-14", "received_total": 190, "notes": "Extrato da Stone" }`,
        response: `200
{ "data": { "receivables": [], "adjustments": [{ "receivable_id": "cl...", "amount": -2.5 }], "expected_total": 192.5, "received_total": 190, "difference": -2.5 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/card-receivables/:id/unconfirm",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Desfaz a conferência de uma parcela de cartão (frente B): apaga o ajuste, limpa o carimbo e o `confirmed_net`. `reason` é obrigatório (3 a 300 caracteres; 422 em `reason`). Parcela não conferida: 409 `NAO_CONFERIDA`; conferida pela antecipação pontual: 409 `CONFERIDA_PELA_ANTECIPACAO` (desfaça a antecipação); venda cancelada: 409 `VENDA_CANCELADA`; inexistente ou de outra conta de cliente: 404. Devolve a parcela, de volta ao estado calculado. Entra no Histórico como `cartao.desfazer_conferencia`, com o motivo.",
        request: `{ "reason": "Conferi a data errada" }`,
        response: `200
{ "data": { "id": "cl...", "status": "a_conferir", "confirmed_net": null, "adjustment": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/payment-requests",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "Os pedidos de pagamento acima do teto (Q227), Query: `status` (`pendente`, `aprovado`, `recusado`, `vencido` ou `decididos`, que junta aprovados, recusados e vencidos do mais recente ao mais antigo, 200 por página; outro valor: 422 em `status`; sem ela, todos) e `before` (só com `status=decididos`: o `decided_at` ISO8601 do último item da página anterior, para trazer os mais antigos; data inválida: 422 em `before`) e `before_id` (junto com `before`: o `id` do último item da página, que desempata pedidos decididos no mesmo instante; sem ele vale só a data). Os pendentes saem do mais antigo ao mais novo (a fila de quem espera há mais tempo primeiro); os demais, do mais novo ao mais antigo. Paginação (Q366, desde 18/11/2026; antes o corte era 200 sem aviso): sem `status=decididos`, `page`, `per_page` (20, 40, 80 ou 100; padrão 20; outro: 422 em `per_page`) e `order` (`asc` ou `desc`; o padrão dos pendentes é `asc`); página além da última devolve a última. `meta: { total, page, per_page }` (nos decididos, `total` conta todos e `per_page` é 200, o tamanho de cada página do cursor). `from` diz de onde sairia o dinheiro (`kind` `gaveta`, `gerencia` ou `conta`); quando o pedido divide o dinheiro, `places` traz cada lugar (`kind`, `id`, `name`, `amount`), e senão vem vazio; `entries` traz as contas do pedido, `reason` o motivo da recusa e `last_failure` a última falha de uma aprovação que não passou (o pedido continua pendente). `decided_by` e `decided_at` ficam nulos enquanto pendente. Pedido `vencido`: o caixa da gaveta de onde o dinheiro sairia foi encerrado antes da aprovação; `decided_by` fica nulo, `decided_at` é a hora do encerramento, `reason` vem preenchido (\"O caixa do pedido foi fechado antes da aprovação.\") e as contas voltam ao a pagar. Entra no Histórico como `pagamento.vencer` e quem pediu recebe um email. 2b-2 (aditivo): `pay_input` traz o que o pedido guardou por conta (`valores`: `entry_id`, `amount`, `discount`, `discount_reason`, `interest`, `fine`, `other_charges`; `origens`: `establishment_id`, `manager_establishment_id`, `bank_account_id`, `amount`) ou nulo quando não guardou nada. Q693 (aditivo): `total_today` é o dinheiro que a aprovação pagaria hoje. Vem só em pedido `pendente` que quita ao menos uma conta com juros e multa calculados pelo sistema (conta que o pedido levou em `valores`, quitando, sem `interest` nem `fine`) e pode ser igual a `total`; nos demais é nulo, inclusive quando o aberto de uma dessas contas mudou desde o pedido ou, com várias origens, quando o total do dia caiu mais que o valor da primeira (nos dois casos a aprovação recusaria) e nos pedidos criados antes desta regra. Vem em toda resposta que devolve o pedido (lista, criação, aprovação e recusa).",
        response: `200
{ "data": [{ "id": "cl...", "status": "pendente", "total": 4911.55, "total_today": null, "created_at": "2026-11-08T14:00:00.000Z", "requested_by": { "id": "cl...", "name": "Fernanda" }, "from": { "kind": "conta", "id": "cl...", "name": "Conta PIX" }, "entries": [{ "entry_id": "cl...", "description": "Mercadorias para revenda", "supplier_or_category": "Mercadorias para revenda", "due_date": "2026-11-20", "amount": 4911.55 }], "reason": null, "last_failure": null, "decided_by": null, "decided_at": null }], "meta": { "total": 1, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/payment-requests/:id/approve",
        auth: "Sessão · emporio:write · só o Gerente geral e o Dono (ação `conta`; o Financeiro e os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Aprova o pedido e paga as contas, como o aprovador, pelo mesmo caminho do pagamento comum (um pagamento e um movimento por conta). O Histórico diz quem pediu e quem aprovou (`pagamento.aprovar`). Saldo menor que o total: 409 `INSUFFICIENT_CASH` em `from`, e o pedido continua pendente com a falha em `last_failure`. Valor das contas diferente do pedido (alguma mudou por fora): 409 `PEDIDO_DESATUALIZADO`, o pedido continua pendente com o motivo em `last_failure`, e o caminho é recusar o pedido e pedir de novo. Pedido já decidido, inclusive o `vencido`: 409 `PEDIDO_NAO_PENDENTE`; inexistente ou de outra conta de cliente: 404. Devolve o pedido, agora `aprovado`. Entrega 4c-3 (aditivo): a resposta traz `paid` (`{ cash_amount, interest, fine }`), o que de fato saiu: com regra de juros e multa ativa os encargos são calculados na data da aprovação e o dinheiro pode passar de `total` (o do pedido). O Histórico `pagamento.aprovar` registra o pedido, o que saiu e os juros e a multa. Q693: a conta que o pedido levou em `valores` quitando, sem `interest` nem `fine`, é paga com o que ela pede no dia da aprovação (aberto, mais juros e multa do dia, mais `other_charges`, menos `discount`) e fica quitada; com várias origens, a diferença entre o total do dia e o `total` do pedido entra na primeira, e o saldo de cada origem é conferido. Se o aberto dessa conta mudou desde o pedido, ou se, com várias origens, o total do dia caiu a ponto de a primeira ficar em zero ou menos: 409 `PEDIDO_DESATUALIZADO` em `request_id`, nada é gravado. O pedido parcial, o com juros ou multa digitados e o criado antes desta regra pagam os valores guardados.",
        response: `200
{ "data": { "id": "cl...", "status": "aprovado", "total": 4911.55, "total_today": null, "created_at": "2026-11-08T14:00:00.000Z", "requested_by": { "id": "cl...", "name": "Fernanda" }, "from": { "kind": "conta", "id": "cl...", "name": "Conta PIX" }, "entries": [{ "entry_id": "cl...", "description": "Mercadorias para revenda", "supplier_or_category": "Mercadorias para revenda", "due_date": "2026-11-20", "amount": 4911.55 }], "reason": null, "last_failure": null, "decided_by": { "name": "Marcos" }, "decided_at": "2026-11-08T15:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/payment-requests/:id/reject",
        auth: "Sessão · emporio:write · só o Gerente geral e o Dono (ação `conta`; o Financeiro e os outros papéis: 403 `FORBIDDEN`) · perfil emporio · recurso `emporio` liberado",
        description: "Recusa o pedido, com `reason` obrigatório (422 `reason`). Nada é pago e as contas voltam a poder ser pagas, adiadas ou canceladas. Pedido já decidido, inclusive o `vencido`: 409 `PEDIDO_NAO_PENDENTE`; inexistente ou de outra conta de cliente: 404. Entra no Histórico como `pagamento.recusar`. Devolve o pedido, agora `recusado`, com o motivo.",
        request: `{ "reason": "Conferir o preço com o fornecedor antes" }`,
        response: `200
{ "data": { "id": "cl...", "status": "recusado", "total": 4911.55, "total_today": null, "created_at": "2026-11-08T14:00:00.000Z", "requested_by": { "id": "cl...", "name": "Fernanda" }, "from": { "kind": "conta", "id": "cl...", "name": "Conta PIX" }, "entries": [], "reason": "Conferir o preço com o fornecedor antes", "last_failure": null, "decided_by": { "name": "Marcos" }, "decided_at": "2026-11-08T15:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/projection",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "O fluxo de caixa projetado (Q228), por semana, só leitura. Query: `establishment_id` (opcional; fora do alcance: 404) e `days` (`30`, `60` ou `90`; padrão 30; outro: 422 em `days`) e `format` (`json`, padrão, ou `csv`: a planilha em português do Brasil, com `;`, vírgula decimal e BOM, `text/csv`; outro valor: 422 em `format`). Parte do saldo de hoje (`opening_balance`, a posição de todos os lugares) e soma por semana o a receber (`fiado` e parcelas de acordo pelo vencimento, `cards` pelo `effective_on` e o `effective_net`, `checks` pelo `good_for`) e o a pagar (`entries` pendentes pelo vencimento e `fixed_estimated`, as despesas fixas automáticas que ainda não nasceram, estimadas com a base de hoje). Baixa agendada (Q370): o movimento da conta com data depois de hoje entra na semana da data, em `receivables.scheduled` (entrada) ou `payables.scheduled` (saída), somado ao total da semana; em Todas as lojas e, por loja, nas contas marcadas só para ela. O que já venceu entra na primeira semana. Conta pendente sem vencimento fica fora das semanas e do saldo, e aparece à parte em `without_due` (`count`, `total`, `entries` com `entry_id`, `name`, `total`; Q273). Por loja (Q699), só entram as contas marcadas apenas para ela, no saldo de abertura e nas semanas; a compartilhada e a de todas as lojas ficam de fora. `notes` avisa a estimativa e, por loja: sem conta só dela, \"A conta bancária é da rede inteira e só entra em Todas as lojas.\"; com conta só dela e outras ativas fora, \"Só as contas marcadas apenas para esta loja entram aqui. As outras são da rede e entram em Todas as lojas.\"; se todas as ativas são só dela, nenhuma das duas. A leitura faz nascer a ocorrência do mês das despesas fixas automáticas.",
        response: `200
{ "data": { "today": "2026-11-08", "days": 30, "establishment_id": null, "opening_balance": 5000, "weeks": [{ "numero": 1, "de": "2026-11-08", "ate": "2026-11-14", "receivables": { "fiado": 320, "cards": 95.5, "checks": 0, "scheduled": 0, "total": 415.5 }, "payables": { "entries": 220, "fixed_estimated": 0, "scheduled": 0, "total": 220 }, "net": 195.5, "closing_balance": 5195.5 }], "closing_balance": 5195.5, "without_due": { "count": 0, "total": 0, "entries": [] }, "notes": ["Despesas fixas com rateio automático dos meses seguintes são estimativa com a base de hoje."] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/cash-flow",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "O fluxo de caixa por dia (Entrega 4b, C37 a C39), só leitura. Query: `de` e `ate` (obrigatórios, `AAAA-MM-DD`, dias de Brasília; `ate` antes de `de`, mais de 400 dias contando as duas pontas, ou `ate` mais de 400 dias depois de hoje: 422 em `ate`; data inválida: 422 em `de` ou `ate`), `agrupar` (`dia`, padrão, `semana` de segunda a domingo, `mes`, `trimestre`, `semestre` ou `ano`; outro valor: 422 em `agrupar`), `company_id` (opcional; empresa inexistente ou de outro tenant: 404) e `format` (`json`, padrão, ou `csv`: uma linha por grupo, mais os blocos de atrasados e sem vencimento; outro valor: 422 em `format`). O escopo são os lugares das disponibilidades (conta, gerência e gaveta ao alcance de quem lê), recortados pela empresa. `opening_balance` é a soma dos movimentos antes de `de` (com `de` no futuro, o saldo projetado da véspera). Cada dia de `days` traz `date`, `inflow`, `outflow`, `closing_balance` e `realized`. Dias antes de hoje são realizados (movimentos do escopo, mais a parcela de cartão que caiu no dia), sem as transferências cujas duas pontas estão no escopo, que não mudam o saldo do conjunto; hoje e depois são projetados com as fontes da projeção por semana (fiado, acordo e conta a receber avulsa pela previsão ou, sem ela, pelo vencimento; cartão pelo `effective_on`; cheque pelo `good_for`; boleto; contas a pagar; despesa fixa sem conta gerada como estimativa; baixa agendada). Hoje soma o já feito (movimentos de hoje e a parcela de cartão que caiu hoje) ao ainda previsto (títulos em aberto, cheque e boleto, que não viraram movimento), sem contar duas vezes, e por isso tem `realized: false`; cheque e boleto com data vencida entram em hoje. `groups` soma os dias de cada grupo, recortado pelo período (`from` e `to` são os dias presentes): `label`, `opening_balance`, `inflow`, `outflow`, `closing_balance`, `min` e `max` (`balance` e `date`, o menor e o maior saldo de fim de dia). `critical_dates` lista os dias com `closing_balance` negativo. `overdue` (título com data vencida) e `without_due` (conta pendente sem vencimento) ficam fora dos dias e do saldo, como na projeção. A leitura faz nascer a ocorrência do mês das despesas fixas automáticas.",
        response: `200
{ "data": { "today": "2026-12-02", "from": "2026-12-01", "to": "2026-12-03", "group_by": "dia", "company_id": null, "opening_balance": 1850, "closing_balance": 1997, "days": [{ "date": "2026-12-01", "inflow": 70, "outflow": 0, "closing_balance": 1920, "realized": true }, { "date": "2026-12-02", "inflow": 47, "outflow": 0, "closing_balance": 1967, "realized": false }, { "date": "2026-12-03", "inflow": 30, "outflow": 0, "closing_balance": 1997, "realized": false }], "groups": [{ "label": "01/12/2026", "from": "2026-12-01", "to": "2026-12-01", "opening_balance": 1850, "inflow": 70, "outflow": 0, "closing_balance": 1920, "min": { "balance": 1920, "date": "2026-12-01" }, "max": { "balance": 1920, "date": "2026-12-01" } }], "critical_dates": [], "without_due": { "count": 0, "total": 0, "entries": [] }, "overdue": { "receivables": 0, "payables": 0, "count": 0 }, "notes": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/reports/receivables-aging",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "O a receber por idade de atraso (Q235): o fiado e as parcelas de acordo em aberto, por cliente e no total, nas faixas `em_dia`, `1-15`, `16-30` e `30+` (dias depois do vencimento efetivo), com `total` em cada linha. É o retrato de hoje, sem período (Q241). Query: `establishment_id` (opcional; fora do alcance: 404) e `format` (`json`, padrão, ou `csv`: planilha com cliente, loja, faixa de idade, valor e vencimento mais antigo; outro valor: 422 em `format`). O devedor sem cadastro (conta a receber avulsa sem cliente) entra só com o que já venceu, agrupado pelo nome digitado (sem diferença de maiúscula nem de espaço nas pontas; não se junta ao cliente cadastrado de mesmo nome): a linha vem com `customer_id` e `phone` nulos, e `customer_name` como foi digitado no título mais antigo. Cada cliente traz `bands` (por faixa com saldo: `band`, `total`, `oldest_due`, `stores`).",
        response: `200
{ "data": { "today": "2026-11-08", "customers": [{ "customer_id": "cl...", "customer_name": "Zé da Silva", "phone": "34 99876-1234", "bands": [{ "band": "16-30", "total": 320, "oldest_due": "2026-10-12", "stores": ["Loja Centro"] }], "em_dia": 0, "1-15": 0, "16-30": 320, "30+": 0, "total": 320 }], "totals": { "em_dia": 0, "1-15": 0, "16-30": 320, "30+": 0, "total": 320 } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/reports/payables-by-due",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "O a pagar por vencimento (Q235): as contas pendentes que vencem até `ate`, por semana de 7 dias a partir de `de` e por nome. Query: `establishment_id` (opcional), `de` e `ate` (AAAA-MM-DD; padrão de hoje a hoje mais 30 dias; até 366 dias; 422 no campo que falhar, `ate` inclusive quando passa do teto) e `format` (`json`, padrão, ou `csv`: planilha com uma linha por conta, semana, identificador da conta, loja, nome, vencimento individual (DD/MM/AAAA), valor em aberto e situação; as contas sem vencimento ficam ao fim e as notas avisam eventual corte; outro valor: 422 em `format`). A conta pendente sem vencimento fica fora das semanas e dos totais e aparece em `without_due` (`count`, `total`, `entries`; Q273). Cada item de semana traz também `overdue_total`. O que venceu antes de hoje entra sempre na primeira semana, em destaque (`overdue`, `overdue_total`), mesmo anterior a `de` (Q243). Lê até 5.000 contas com vencimento e, em consulta separada, até 5.000 sem vencimento, com aviso nas notas quando atinge o teto.",
        response: `200
{ "data": { "de": "2026-11-08", "ate": "2026-12-08", "weeks": [{ "de": "2026-11-08", "ate": "2026-11-14", "total": 220, "overdue": false, "items": [{ "name": "Aluguel", "total": 220, "overdue_total": 0 }] }], "by_name": [{ "name": "Aluguel", "total": 220, "overdue_total": 0 }], "overdue_total": 0, "total": 220, "without_due": { "count": 0, "total": 0, "entries": [] } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/reports/cash-by-place",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "A posição de caixa por lugar (Q235): o saldo de hoje de cada gaveta, gerência e conta (`balance`) e o que se moveu em cada uma no período, por origem (`period.entradas`, `period.saidas`, `by_origin`). Query: `establishment_id` (opcional), `de` e `ate` (como no a pagar por vencimento; até 366 dias) e `format` (`json`, padrão, ou `csv`: planilha com lugar, tipo e saldo; outro valor: 422 em `format`). Por loja (Q699), só entram as contas bancárias marcadas apenas para ela; as outras são da rede e só entram em Todas as lojas. Na conta, a parcela de cartão do período entra com a origem `cartao`. Entrega 4a (C29, aditivo): `company_id` opcional deixa só as lojas e contas da empresa (e o CSV acompanha); empresa que não existe: 404 em `company_id`.",
        response: `200
{ "data": { "de": "2026-11-01", "ate": "2026-11-08", "places": [{ "kind": "conta", "id": "cl...", "name": "Conta principal", "establishment_id": null, "balance": 5000, "period": { "entradas": 95.5, "saidas": 220, "by_origin": [{ "origin": "cartao", "label": "Cartão", "entradas": 95.5, "saidas": 0 }] } }], "total_balance": 5000 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/period-closes",
        auth: "Sessão · emporio:read · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 6a (C111): os fechamentos de mês, um por linha, vigentes (`active: true`) e reabertos, do mês mais recente para o mais antigo. Filtros opcionais: `company_id` (inexistente ou de outro tenant: 404 em `company_id`) e `year`. Cada linha traz a empresa, o mês (`AAAA-MM`), o tipo (`financeiro` ou `economico`), quem fechou e quando, quem reabriu, quando e o motivo, e o `snapshot` (o retrato congelado na hora de fechar).",
        response: `200
{ "data": [{ "id": "cl...", "company_id": "cl...", "company_name": "Agromax Ltda", "month": "2026-11", "kind": "financeiro", "active": true, "closed_at": "2026-12-03T12:00:00.000Z", "closed_by": "Fulana", "reopened_at": null, "reopened_by": null, "reopen_reason": null, "snapshot": {} }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/period-closes/preview",
        auth: "Sessão · emporio:read · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 6a (C110, C111): o retrato que o fechamento gravaria, calculado agora e sem gravar nada. Query: `company_id` e `month` (`AAAA-MM`, 422 em `month` se inválido). `summary.places` traz, por conta bancária, por gaveta e pelo dinheiro com a gerência de cada loja da empresa, `opening_balance`, `inflow`, `outflow` e `closing_balance` (as mesmas contas do extrato do mês), nessa ordem: `kind: \"conta\"`, `\"gaveta\"` e `\"gerencia\"` (na gaveta e na gerência, `id` e `name` são os da loja). Gaveta ou gerência com saldo inicial, saldo final e linhas zerados não aparece. `pendencias` traz `unreconciled` (movimentos do mês sem carimbo: `count` e `total`), `balance_checks` (o último saldo informado do banco no mês, por conta, com a diferença), `checks_not_cleared` (cheques recebidos e ainda não compensados) e `cards_to_credit` (parcelas de cartão com previsão no mês e sem conferência). As pendências não impedem fechar. Entrega 6b (C115, C116): `kind=economico` devolve o retrato do resultado, sem gravar: `formato: 1`, `lojas` (uma por loja da empresa, as não arquivadas e as arquivadas com movimento no mês, com a `apuracao` em centavos que o fechamento congelaria), `resumo` (por loja e `total`: `sales`, `margin`, `fixed_expenses`, `losses`, `result`) e `pendencias` (`a_classificar` com `count` e `total` das despesas da empresa vencidas no mês, `fixas_nao_pagas`, `itens_estimados`, `perdas_sem_custo`). Sem `kind`, vale o financeiro; `kind` desconhecido: 422 em `kind`.",
        response: `200
{ "data": { "month": "2026-11", "company": { "id": "cl...", "name": "Agromax Ltda" }, "summary": { "places": [{ "kind": "conta", "id": "cl...", "name": "Conta principal", "opening_balance": 100, "inflow": 50, "outflow": 20, "closing_balance": 130 }] }, "pendencias": { "unreconciled": { "count": 2, "total": 70 }, "balance_checks": [], "checks_not_cleared": { "count": 0, "total": 0 }, "cards_to_credit": { "count": 0, "total": 0 } } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/period-closes",
        auth: "Sessão · emporio:write · OWNER sempre; Financeiro com a permissão `fechar_financeiro` (403 para os demais)",
        description: "Entrega 6a (C106, C111): fecha o financeiro de um mês de uma empresa e grava o retrato. Corpo: `company_id`, `month` (`AAAA-MM`) e `operation_key` (opcional) e `kind` (`financeiro`, o padrão, ou `economico`, que fecha o resultado do mês com a permissão `fechar_economico`, grava o retrato das lojas da empresa e recusa `JA_FECHADO` com a frase do resultado; um não depende do outro; `kind` desconhecido: 422 em `kind`). Só se fecha um mês anterior ao mês de hoje em Brasília: senão 422 `MES_NAO_TERMINOU` em `month`. Mês já fechado na empresa: 409 `JA_FECHADO` em `month`. Meses fecham em qualquer ordem. Com o mês fechado, a escrita financeira da empresa com data dentro dele recusa 409 `PERIODO_FECHADO` no campo da data. `operation_key` repetida (ou concorrente) grava uma linha só e devolve o mesmo fechamento com 200.",
        request: `{ "company_id": "cl...", "month": "2026-11", "operation_key": "k-60" }`,
        response: `201
{ "data": { "id": "cl...", "company_id": "cl...", "month": "2026-11", "kind": "financeiro", "closed_at": "2026-12-03T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/period-closes/:id/reopen",
        auth: "Sessão · emporio:write · OWNER sempre; Financeiro com a permissão `reabrir_financeiro` (403 para os demais)",
        description: "Entrega 6a (C111): reabre um mês fechado. Corpo: `reason` (obrigatório, até 300 caracteres: 422 `reason`) e `operation_key` (opcional). Mês já reaberto: 409 `JA_REABERTO` em `close_id`. Fechamento inexistente ou de outro tenant: 404 em `close_id`. Depois de reabrir, a escrita volta a valer e fechar de novo grava um retrato novo (uma segunda linha). O Histórico guarda `fechamento.fechar` e `fechamento.reabrir`. `operation_key` repetida devolve o mesmo resultado.",
        request: `{ "reason": "Faltou lançar uma conta de novembro", "operation_key": "k-61" }`,
        response: `200
{ "data": { "id": "cl...", "company_id": "cl...", "month": "2026-11", "kind": "financeiro", "reopened_at": "2026-12-04T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/settings/tax-regimes",
        auth: "Sessão · emporio:read · qualquer papel com função no Empório",
        description: "Entrega 7a (C121, A16 e A17): as vigências do regime de impostos e da dedução sobre a venda, por empresa, da mais recente para a mais antiga. Query: `company_id` (opcional; inexistente ou de outra conta: 404 em `company_id`). Sem vigência gravada, a empresa vale `nao_informado` com dedução não informada (nula): ausente não é zero.",
        response: `200
{ "data": [{ "id": "cl...", "company_id": "cl...", "valid_from": "2026-06-01", "regime": "lucro_presumido", "sales_deduction_pct": 9.25, "updated_by_user_id": "cl...", "created_at": "2026-12-03T12:00:00.000Z" }], "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/settings/tax-regimes",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 7a (C121): cria a vigência do regime de uma empresa a partir de `valid_from`; se já existe uma nessa data, ela é corrigida (uma linha por empresa e data). Corpo: `company_id`, `valid_from` (AAAA-MM-DD, 422 em `valid_from`), `regime` (`nao_informado`, `simples_nacional`, `lucro_presumido` ou `lucro_real`; 422 em `regime`) e `sales_deduction_pct` (0 a 100, até 2 casas; ausente ou nulo = não informado; 422 em `sales_deduction_pct`). Vale a vigência de maior `valid_from` que já começou no primeiro dia do mês lido. O Histórico grava a escrita.",
        request: `{ "company_id": "cl...", "valid_from": "2026-06-01", "regime": "lucro_presumido", "sales_deduction_pct": 9.25 }`,
        response: `200
{ "data": { "id": "cl...", "company_id": "cl...", "valid_from": "2026-06-01", "regime": "lucro_presumido", "sales_deduction_pct": 9.25, "updated_by_user_id": "cl...", "created_at": "2026-12-03T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/settings/calendar",
        auth: "Sessão · emporio:read · qualquer papel com função no Empório",
        description: "Entrega 7a (C121, A18 e A21): os dias comerciais (`commercial_weekdays`, 0 = domingo; padrão segunda a sexta) e os limites da curva ABC (`abc_limit_a` e `abc_limit_b`, em %; padrão 80 e 95). `is_default` é verdadeiro enquanto os valores são os neutros de fábrica (a tela diz \"a definir com a Agromax\").",
        response: `200
{ "data": { "commercial_weekdays": [1, 2, 3, 4, 5], "abc_limit_a": 80, "abc_limit_b": 95, "is_default": true }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/settings/calendar",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 7a (C121): grava os dias comerciais e os limites da ABC; cada campo é opcional. `commercial_weekdays`: ao menos um dia, de 0 a 6 (repetidos somem; 422 em `commercial_weekdays`). Limites: inteiros com 0 < A < B < 100 considerando o que vai valer (o novo ou o gravado); a recusa 422 vai em `abc_limit_b` quando o B veio no pedido, senão em `abc_limit_a`.",
        request: `{ "commercial_weekdays": [1, 2, 3, 4, 5, 6], "abc_limit_a": 70, "abc_limit_b": 90 }`,
        response: `200
{ "data": { "commercial_weekdays": [1, 2, 3, 4, 5, 6], "abc_limit_a": 70, "abc_limit_b": 90, "is_default": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/settings/holidays",
        auth: "Sessão · emporio:read · qualquer papel com função no Empório",
        description: "Entrega 7a (C121, A19): os feriados do calendário comercial, por data. `establishment_id` nulo vale para todas as lojas; preenchido, só para aquela loja (a exceção por loja).",
        response: `200
{ "data": [{ "id": "cl...", "date": "2026-12-25", "name": "Natal", "establishment_id": null, "establishment_name": null }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/settings/holidays",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 7a (C121): cadastra um feriado. Corpo: `date` (AAAA-MM-DD, 422 em `date`), `name` (até 80 caracteres, 422 em `name`) e `establishment_id` (opcional; ausente = todas as lojas; loja inexistente ou de outra conta: 404 em `establishment_id`). A mesma data para a mesma loja (ou para \"todas as lojas\" duas vezes): 409 `DUPLICATE_HOLIDAY` em `date`; a exceção de uma loja convive com o feriado geral da mesma data.",
        request: `{ "date": "2026-12-25", "name": "Natal", "establishment_id": null }`,
        response: `201
{ "data": { "id": "cl...", "date": "2026-12-25", "name": "Natal", "establishment_id": null, "establishment_name": null }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/settings/holidays/:id",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 7a (C121): remove um feriado. Inexistente ou de outra conta: 404.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/settings/harvests",
        auth: "Sessão · emporio:read · qualquer papel com função no Empório",
        description: "Entrega 7a (C121, A20): as safras, da que começou por último para a mais antiga.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Safra 2026/27", "starts_on": "2026-09-01", "ends_on": "2027-03-31" }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/settings/harvests",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 7a (C121): cadastra uma safra, que pode cruzar o ano. Corpo: `name` (até 80 caracteres, 422 em `name`), `starts_on` e `ends_on` (AAAA-MM-DD; 422 no campo inválido; fim antes do início: 422 em `ends_on`).",
        request: `{ "name": "Safra 2026/27", "starts_on": "2026-09-01", "ends_on": "2027-03-31" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Safra 2026/27", "starts_on": "2026-09-01", "ends_on": "2027-03-31" }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/settings/harvests/:id",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 7a (C121): remove uma safra. Inexistente ou de outra conta: 404.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/availability",
        auth: "Sessão · emporio:read · Financeiro, Gerente geral e Dono (os outros papéis: 403)",
        description: "As disponibilidades de hoje (Entrega 4a, C35). Por lugar (conta, gerência e gaveta ao alcance de quem lê): `own` (o saldo, a soma das movimentações), `limit` (o limite bancário vigente hoje, só conta; nulo sem limite vigente), `used` (`max(0, -own)`), `available` (`own + limit`) e `situation`: `ok` (saldo zero ou mais), `usando_limite` (negativo, dentro do limite), `excedido` (negativo além do limite, ou negativo sem nunca ter tido limite) e `limite_vencido` (negativo, sem limite vigente, em conta que já teve limite; um limite que ainda vai começar não conta). Os lugares vêm agrupados por empresa em `companies`, cada uma com `positive_total` e `negative_total` SEPARADOS, `net_total`, `limit_total`, `used_total` e `available_total`. `consolidated` traz os mesmos totais e `note`: com mais de uma empresa no resultado, a frase \"Soma de empresas diferentes: o dinheiro de uma não está livre para a outra.\"; com uma só, nulo. `company_id` opcional deixa só aquela empresa (que não existe ou é de outro tenant: 404 em `company_id`). `format=csv` baixa a planilha. O limite só informa: nada aqui bloqueia pagamento ou transferência.",
        response: `200
{ "data": { "today": "2026-12-01", "companies": [{ "company_id": "cl...", "company_name": "Agromax Ltda", "places": [{ "kind": "conta", "id": "cl...", "name": "Conta principal", "establishment_id": null, "own": -30, "limit": 100, "used": 30, "available": 70, "situation": "usando_limite" }], "positive_total": 0, "negative_total": -30, "net_total": -30, "limit_total": 100, "used_total": 30, "available_total": 70 }], "consolidated": { "positive_total": 0, "negative_total": -30, "net_total": -30, "limit_total": 100, "used_total": 30, "available_total": 70, "note": null } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payables/pay",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Paga várias contas de uma vez, cada uma pelo valor dela, saindo de um de três lugares (Q585): a gaveta (`from.establishment_id`), o dinheiro que está com a gerência da loja (`from.manager_establishment_id`) OU a conta (`from.bank_account_id`): um pagamento e um movimento `pagamento_despesa` por conta. Cada origem é exatamente um dos três (dois ou nenhum: 422 `VALIDATION_ERROR`, \"Diga de onde sai o dinheiro: a gaveta, a gerência OU uma conta.\", em `from`, ou em `origens`). Pela gerência (Q586): só quem é gestor daquela loja paga (os outros, inclusive o Financeiro: 422 `VALIDATION_ERROR`; loja que o usuário não vê: 404); não precisa de caixa nem de turno (`cash_register_id` é ignorado, e vale com o caixa fechado); o saldo da gerência nunca fica negativo, conferido dentro da transação, e `confirmar_saldo_negativo` não vale para ele (409 `INSUFFICIENT_CASH`, \"Saldo insuficiente com a gerência da <loja>: há R$ X e as contas somam R$ Y.\"); a loja da gerência é da mesma empresa de cada conta paga; data futura continua só de conta bancária; acima do teto vira pedido de aprovação, que guarda a origem e confere o saldo na aprovação; o movimento sai com `manager_establishment_id`, sem caixa e sem turno, e o estorno devolve o dinheiro à gerência. A gaveta e a gerência da mesma loja são origens diferentes. `from` e `origens` da resposta trazem `manager_establishment_id`. Só esta rota aceita o campo: compra, nota, custo de máquina e lote continuam com gaveta ou conta. Da gaveta, o dinheiro sai de um turno aberto da loja (`cash_register_id` opcional, recusas `CASH_CLOSED` e `CASH_REGISTER_REQUIRED` como na venda), e o saldo que conta é o do caixa desse turno. Saldo menor que o total: 409 `INSUFFICIENT_CASH` em `from`. Conta de fora do Empório, já paga ou cancelada: 422 `entry_ids`. `paid_at` opcional (padrão agora; data depois de hoje: 422 `paid_at`, \"A data não pode ser futura.\"). O `/financeiro` do Tibé recusa quitar conta do Empório (422 `ENTRY_DO_EMPORIO`) desde 07/11/2026: a conta só se paga por aqui. Desde 08/11/2026 (Q227): se o total passa do teto da conta (`payment_approval_limit`) e quem paga não é Gerente geral nem Dono, nada é pago: a resposta é `201` com `waiting_approval: true` e o `request` (o pedido de pagamento, ver `finance/payment-requests`), e os Aprovadores com telefone recebem o aviso pelo WhatsApp do Tibé. O pagamento feito traz `waiting_approval: false`. Conta que já está num pedido pendente: 409 `CONTA_EM_APROVACAO` em `entry_ids` (vale também para cancelar, adiar e corrigir essa conta). Desde a Entrega 2a (Documento Mestre), campos novos, todos opcionais e aditivos: `valores` (`[{ entry_id, amount }]`, o valor de cada conta; sem ele paga o aberto de cada uma; maior que o aberto: 422 `AMOUNT_EXCEEDS_OPEN` em `valores`; menor deixa a conta pendente, a baixa parcial), `operation_key` (repetir devolve a liquidação já gravada, com `replayed: true`, sem pagar de novo) e `confirmar_saldo_negativo` (Q402: saindo de conta bancária sem saldo, a primeira chamada recusa com 409 `SALDO_NEGATIVO_CONFIRMAR` em `from`, com `saldo_atual` e `saldo_resultante` em `error.details`; reenviar com `true` paga e a conta fica negativa; a gaveta segue `INSUFFICIENT_CASH`). Cada item de `payments` traz `balance` (o que falta na conta depois da baixa) e `situation` (`aberta`, `parcial` ou `liquidada`), e a resposta traz `settlement_id`, a liquidação que agrupa as baixas, que se estorna em `settlements/:id/reverse`. Valor parcial, desconto, encargos ou várias origens acima do teto de aprovação, por quem não é Gerente geral nem Dono, abrem o pedido de aprovação guardando o que foi pedido (`pay_input`): aprovar paga exatamente esses valores (menos na conta que o pedido quita com juros e multa calculados pelo sistema, paga com os encargos do dia da aprovação, Q693), e recusa com 409 `PEDIDO_DESATUALIZADO` se o que falta pagar mudou e o valor guardado não cabe mais. A `operation_key` repetida compara o pedido inteiro (valores, origens, inclusive sem movimento de caixa): conteúdo diferente é 409 `CONFLICT`. `GET /api/v1/emporio/payables` ganha `situation` em cada conta (`paid_amount` é o pago líquido e `open_amount` o saldo). Desde a Entrega 2b, `origens` (`[{ from: { establishment_id | manager_establishment_id | bank_account_id }, amount, cash_register_id? }]`, por exemplo `[{ \"from\": { \"manager_establishment_id\": \"cl...\" }, \"amount\": 300 }, { \"from\": { \"bank_account_id\": \"cl...\" }, \"amount\": 200 }]`) paga por várias origens (gavetas, gerências e contas) em vez de `from`: a soma tem de bater com o dinheiro das contas (422 `TOTAL_MISMATCH` em `origens`), cada origem confere o seu saldo e a sua empresa, e a resposta traz `origens`. Q412: o desconto obtido (`discount`) segue a mesma regra de papel (403 `DISCOUNT_NOT_ALLOWED`) e exige sempre `discount_reason` (422 `DISCOUNT_REASON_REQUIRED`). Entrega 4c-3 (aditivo, juros e multa automáticos, desligados por padrão): com regra do lado `pagar` ativa para a conta (avulsa, compra ou frete, fora de cartão e de entre empresas) e atraso depois da carência, `interest` e `fine` ausentes ou nulos entram sozinhos, calculados sobre o principal da baixa na data do pagamento (no pedido aprovado, na data da aprovação); sem `valores`, somam-se ao dinheiro, e com `valores` saem do dinheiro dito antes do principal. Mandar menos que o calculado (inclusive `0`) é só da gestão (403 `CHARGES_WAIVER_NOT_ALLOWED`) e exige `charges_waiver_reason` por conta em `valores`, até 300 caracteres (422 `CHARGES_WAIVER_REASON_REQUIRED` em `charges_waiver_reason`); o Histórico grava `encargos.dispensa`. O teto de aprovação (`payment_approval_limit`) compara o maior entre o principal (mais os cheques) e o dinheiro que sai, com juros e multa calculados na data da baixa: uma conta vencida cujos encargos passam do teto vira pedido, e um desconto grande não deixa uma conta acima do teto escapar da aprovação. O `total` do pedido não muda com isso: a conta com valor dito em `valores` entra por ele, e a sem valor dito pelo principal, sem os encargos. Entrega 3 (RF-FIN-027, C26, R3), `check_ids` opcional e aditivo: repassa cheques da carteira (`recebido` ou `reapresentado`, completos, de loja da mesma empresa da despesa) ao fornecedor. Vale para UMA conta por pagamento (lote com cheque: 422 `CHECK_SINGLE_ENTRY` em `check_ids`). Cada cheque vira uma baixa própria da conta (sem movimento de caixa, sem tocar em conta bancária nem gaveta) e passa a `repassado`, com `supplier_id`, `passed_at` e `passed_payment_id`. Sem `valores`, o dinheiro é o aberto menos os cheques (pode ser zero); com `valores`, o cheque se soma ao dinheiro dito e os dois juntos não passam do aberto (422 `AMOUNT_EXCEEDS_OPEN`). Cheques somando mais que o aberto: 422 `CHECK_EXCEEDS_PAYMENT` (sem troco). Pagamento coberto só por cheques dispensa `from` e `origens` (e a origem que vier com zero de dinheiro não passa por turno, empresa nem saldo); se sobra dinheiro, a origem é obrigatória (422 `from`). O pedido de aprovação só com cheque fica sem origem. Cheque que não existe: 404; fora da carteira: 409 `CHECK_STATUS`; incompleto: 409 `CHEQUE_INCOMPLETO`; de outra empresa: 409 `EMPRESAS_DIFERENTES`, tudo em `check_ids`. As baixas de cheque vêm em `payments` com `check_id` e `cash_amount` zero. O pedido de aprovação guarda `check_ids` em `pay_input`, e a aprovação revalida os cheques. O estorno da baixa paga com cheque repassado recusa 409 `CHECK_IN_PAYMENT`: o caminho é `checks/:id/supplier-return`. Q589: com `paid_at` num dia passado, a gaveta e a gerência conferem também o saldo no fim de cada dia, daquele até hoje, e o 409 `INSUFFICIENT_CASH` diz o dia (\"Em 20/12 havia R$ X ...\").",
        request: `{ "entry_ids": ["cl...", "cl..."], "from": { "manager_establishment_id": "cl..." } }`,
        response: `201
{ "data": { "waiting_approval": false, "total": 9.5, "from": { "establishment_id": null, "manager_establishment_id": "cl...", "bank_account_id": null }, "settlement_id": "cl...", "payments": [{ "entry_id": "cl...", "amount": 5, "financial_payment_id": "cl...", "balance": 0, "situation": "liquidada" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payments/:id/reverse",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (Gestor e Vendedor: 403); outro tenant: 404",
        description: "Estorna uma baixa (de pagar conta ou de receber fiado) sem apagá-la (Entrega 2a). Cria uma baixa de valor negativo ligada à original (`reverses_payment_id`) e um movimento de caixa inverso, na data do estorno, no mesmo lugar do original (gaveta ou conta; direção oposta, valor sempre positivo, origem `estorno_baixa`). A conta que deixa de estar coberta volta a `pending`. `operation_key` e `reason` obrigatórios (sem motivo: 422 `REASON_REQUIRED` em `reason`). `amount` opcional: sem ele estorna o que falta da baixa; acima do que ainda se pode estornar: 422 `AMOUNT_EXCEEDS_REVERSIBLE` em `amount`; baixa já estornada por inteiro: 409 `PAYMENT_ALREADY_REVERSED`. A original ganha `reversed_at` só quando o estorno a zera (estorno parcial é possível, até o teto). `occurred_on` (AAAA-MM-DD, padrão hoje; outro dia só quem muda a data da baixa; antes da baixa: 422). Baixa da fazenda: 422 `NOT_EMPORIO`; baixa que não veio de pagar conta nem de receber fiado: 422 `NOT_REVERSIBLE`; baixa que já é um estorno: 422 `PAYMENT_IS_REVERSAL`; conta cancelada: 409 `ENTRY_CANCELED`. Estorno que tira dinheiro da gaveta sem saldo: 409 `INSUFFICIENT_CASH`; da conta bancária sem saldo: 409 `SALDO_NEGATIVO_CONFIRMAR` (com `error.details`), e `confirmar_saldo_negativo: true` o aceita. Chave repetida devolve o estorno gravado com 200; a chave de outra operação: 409 `CONFLICT` em `operation_key`. Q589: com `occurred_on` num dia passado, a gaveta confere também o saldo no fim de cada dia, daquele até hoje, e o 409 `INSUFFICIENT_CASH` diz o dia (\"Em 20/12 havia R$ X ...\").",
        request: `{ "operation_key": "k-9", "reason": "Pagou a mais", "amount": 300 }`,
        response: `201
{ "data": { "settlement_id": "cl...", "operation_key": "k-9", "occurred_at": "2026-12-01T15:00:00.000Z", "reason": "Pagou a mais", "total": 300, "reversals": [{ "payment_id": "cl...", "reversal_payment_id": "cl...", "entry_id": "cl...", "amount": 300, "fully_reversed": false, "balance": 300, "situation": "parcial" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/settlements",
        auth: "Sessão · emporio:write · receber: OWNER, ADMIN e OPERADOR com a loja no vínculo (o Administrativo em todas, sem desconto); pagar: Gestor da loja ou quem é do dinheiro",
        description: "Liquida em lote (Entrega 2b, C14): receber de vários clientes (`kind: \"receber\"`, com `linhas`) ou pagar a vários fornecedores (`kind: \"pagar\"`, com `entry_ids` e, se quiser, `valores` e `origens`) numa liquidação só e numa transação só: se uma linha falha, nada é gravado. A resposta traz o `settlement_id`, que se estorna em `settlements/:id/reverse` (todas as linhas de uma vez). Cada baixa entra no Histórico (`fiado.receber` ou `despesa.pagar`) e o lote ganha uma linha-resumo `liquidacao.lote` (quantas baixas e o total em dinheiro), gravada logo depois da liquidação e fora da transação dela: se só o resumo falhar, a liquidação segue valendo e a resposta é a de sucesso. Receber: `operation_key`, `establishment_id` e `linhas` (`customer_id`, que só pode faltar na linha de um título sem cliente (devedor \"outro\") com `entry_id`: sem os dois, 422 em `linhas`; `method` `dinheiro`, `pix` ou `cheque`, `amount` em dinheiro (ou o valor do cheque), e opcionais `check` (só no cheque), `entry_id`, `bank_account_id`, `cash_register_id`, `discount`, `discount_reason`, `interest`, `fine`, `other_charges`; desconto e encargos pedem `entry_id`). `total` opcional: se vier e não bater com a soma das linhas, 422 `TOTAL_MISMATCH` em `linhas`. Cheque como meio (Entrega 3): `method: \"cheque\"` com `check`, as mesmas regras de `receivables/receive` (exige o cliente da linha; a resposta traz `check_ids`). Cada linha respeita a empresa da loja do título (422 em `linhas`). Pagar: as mesmas regras de `payables/pay`; a soma de `origens` tem de bater com o dinheiro das contas (422 `TOTAL_MISMATCH` em `origens`). Chave repetida com o mesmo conteúdo devolve a liquidação gravada com 200; outro conteúdo: 409 `CONFLICT` em `operation_key`. Q412: valem as regras de papel e de motivo do desconto de `receivables/receive` e `payables/pay` (403 `DISCOUNT_NOT_ALLOWED`, 422 `DISCOUNT_REASON_REQUIRED`) e o teto de aprovação do pagar, que compara o maior entre o principal (mais os cheques) e o dinheiro que sai, com juros e multa (o desconto não baixa o valor comparado). Entrega 4c-3 (aditivo): os juros e a multa automáticos e `charges_waiver_reason` (por linha de `receber` e por item de `valores` em `pagar`) valem como em `receivables/receive` e `payables/pay`.",
        request: `{ "kind": "receber", "operation_key": "k-20", "establishment_id": "cl...", "total": 150, "linhas": [{ "customer_id": "cl...", "method": "dinheiro", "amount": 100 }, { "customer_id": "cl...", "method": "pix", "amount": 50 }] }`,
        response: `201
{ "data": { "kind": "receber", "settlement_id": "cl...", "amount": 150, "principal_amount": 150, "charges_amount": 0, "discount_amount": 0, "cash_amount": 150, "parts": [{ "entry_id": "cl...", "customer_id": "cl...", "method": "dinheiro", "amount": 100 }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/settlements/:id/reverse",
        auth: "Sessão · emporio:write · Financeiro, Gerente geral e Dono (Gestor e Vendedor: 403); outro tenant: 404",
        description: "Estorna de uma vez todas as baixas vivas de uma liquidação (a operação de pagar ou receber que as agrupou), numa transação só: se uma recusa, nenhuma é estornada. Mesmas regras, recusas e idempotência do estorno de uma baixa, menos `amount` (a liquidação estorna o que falta de cada baixa). Liquidação sem baixa viva: 409 `PAYMENT_ALREADY_REVERSED`; liquidação que é ela mesma um estorno: 422 `NOT_REVERSIBLE`. A resposta lista um item por baixa estornada. Q589: com `occurred_on` num dia passado, a gaveta confere também o saldo no fim de cada dia, daquele até hoje, e o 409 `INSUFFICIENT_CASH` diz o dia (\"Em 20/12 havia R$ X ...\").",
        request: `{ "operation_key": "k-10", "reason": "Liquidação errada" }`,
        response: `201
{ "data": { "settlement_id": "cl...", "operation_key": "k-10", "total": 500, "reversals": [{ "payment_id": "cl...", "reversal_payment_id": "cl...", "entry_id": "cl...", "amount": 200, "fully_reversed": true, "balance": 200, "situation": "aberta" }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result",
        auth: "Sessão · emporio:read · só OWNER e ADMIN; com vínculo, só as lojas dele (404 `establishment_id` nas outras)",
        description: "Resultado da Loja no mês (F4a, Q101), calculado na leitura. Query: `establishment_id` (ou `all`, a visão somada das lojas não arquivadas e das arquivadas com movimento no mês, só para quem não tem vínculo: 403 `FORBIDDEN`; a resposta ganha `stores`, uma linha por loja, cada uma com `archived`, verdadeiro na loja arquivada), `month` (AAAA-MM, 422 `month`), `company_id` opcional (desde 03/12/2026, só com `establishment_id=all`: o quadro soma só as lojas daquela empresa, congeladas ou vivas, com `frozen` só delas; com loja específica: 422 `company_id`; empresa de outra conta ou inexistente: 404 `company_id`; empresa arquivada ainda filtra). Devolve `sales`, `cost`, `variable_expenses` (regras mais `card_fees`), `margin` e `margin_pct`, `losses` (perdas e quebras, linha própria), `losses_detail` (`stock_losses`, `transfer_differences`, `cash_count_differences` e `handover_differences`, a diferença das sangrias e malotes confirmados no mês, em reais, positivo é perda; já somada em `losses` e no `result`), `fixed_expenses`, `freight` (desde 09/11/2026, o frete de entrega como repasse: `received` é o frete cobrado nas vendas do mês, `paid` o valor das contas \"Frete de entrega\" não canceladas, `difference` a diferença; fora de `variable_expenses` e da margem, e a visão `stores` traz o mesmo por loja), `anticipation_costs` (as despesas \"Antecipação de recebíveis\" não canceladas do mês, pela data da operação; despesa financeira, fora de `variable_expenses` e da margem; a visão `stores` traz por loja), `boleto_interest` e `boleto_discount` (desde 19/11/2026, também em cada item de `stores`: a diferença entre o valor pago e o original nos boletos pagos da loja; `boleto_interest` soma os pagos a mais, \"Juros recebidos\", `boleto_discount` os pagos a menos, \"Desconto concedido\"; contam no mês do `paid_on` do boleto, mesmo quando essa data ainda é futura, ou seja, agendada), `discount_given`, `discount_obtained`, `charges_received` e `charges_paid` (Entrega 2b, também em cada item de `stores`: o desconto dado ao receber um fiado, o desconto obtido ao pagar uma conta, e os juros, multa e acréscimos recebidos e pagos nas baixas; contam no mês do `paid_at` da baixa, da loja do lançamento, já líquidos de estorno: o estorno leva os mesmos valores com sinal trocado e, se cair em outro mês, deixa o valor negativo no mês dele), `result` (margem menos perdas, fixas, `anticipation_costs`, `card_cost.adjustments`, `boleto_discount`, `discount_given` e `charges_paid`, mais `freight.difference`, `boleto_interest`, `discount_obtained` e `charges_received`), `card_cost` (desde 09/11/2026, o custo efetivo do cartão no mês, também em cada item de `stores`: `card_sales` é o que passou no débito e no crédito nas vendas concluídas do mês, `mdr` as taxas de cartão (`card_fees`), `anticipation` o custo de antecipação, `adjustments` (frente B, 17/11/2026) a soma dos ajustes da conferência do cartão no mês, pela data da parcela (positivo quando caiu menos que o previsto) e `pct` o (`mdr` + `anticipation` + `adjustments`) sobre `card_sales`, com 2 casas, nulo sem venda no cartão), `break_even` (`status` `ok`, `sem_dados` ou `nao_se_paga`; `amount` e `missing`, nunca negativo), `tracking` (vendas por dia, acumulado e projeção linear) e `estimated` com `estimated_reasons`. Com `establishment_id=all` e `company_id` (filtro Empresa), o `franchisee_credit.paid` conta só os pagamentos sem loja cuja conta bancária é da empresa; o pagamento sem loja e sem conta fica fora do filtro (sem `company_id` entra todo, como sempre). Comissões (Onda C, Q490): `commissions` traz `sellers` (a comissão do vendedor do mês: das vendas pela data da venda, menos a das devoluções pela data da devolução) e `franchisees` (só o crédito da venda feita em 15/12/2026, `franchisee_credit_charged` falso, em que a loja pagou o crédito; líquido de devolução), os dois como despesa na data da venda e já dentro de `variable_expenses`, `margin` e `result` (a visão somada traz o mesmo em `stores[]`). Nas vendas da regra de hoje (Q504, `franchisee_credit_charged` verdadeiro) o cliente paga o crédito, e ele é só repasse: `franchisee_credit` traz o extrato (`received`, `returned` e `paid`, este o pago no mês), fora de `margin` e `result`, e fica zerado em `franchisees`. O pagamento ao franqueado ou ao vendedor só quita o extrato, sem virar despesa de novo. Mês fechado antes da Onda C lê `commissions` zerado. No mês fechado, a loja arquivada que o retrato não traz fica fora da visão somada, e o retrato sem `handover_differences` a lê como 0.",
        response: `200
{ "data": { "month": "2026-11", "sales": 12000, "cost": 6000, "variable_expenses": 600, "margin": 5400, "margin_pct": 45, "losses": 100, "losses_detail": { "stock_losses": 80, "transfer_differences": 0, "cash_count_differences": 20, "handover_differences": 0 }, "fixed_expenses": 3000, "anticipation_costs": 0, "boleto_interest": 0.2, "boleto_discount": 0, "discount_given": 0, "discount_obtained": 0, "charges_received": 0, "charges_paid": 0, "result": 2300.2, "card_cost": { "card_sales": 300, "mdr": 10.5, "anticipation": 9, "adjustments": 0, "pct": 6.5 }, "break_even": { "status": "ok", "amount": 6666.67, "missing": 0, "margin_pct_used": 45, "basis": "mes" }, "estimated": false, "estimated_reasons": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/products",
        auth: "Sessão · emporio:read · só OWNER e ADMIN; `establishment_id=all` só sem vínculo (403 `FORBIDDEN`)",
        description: "Produtos do mês (F4b, Q104): `top_sales` e `top_margin`, até 10 cada, ordenados por `sales` e por `margin` (desempate pelo nome). Query: `establishment_id` (id ou `all`), `month` (AAAA-MM). Cada linha: `emporio_product_id`, `name`, `base_unit`, `quantity` (unidade-base), `sales`, `cost`, `variable_expenses` (o \"Vendeu, Pagou\" rateado pelo valor dos itens, a taxa de cartão entre todos, mais a comissão do vendedor, rateada pelo valor de cada item, e o crédito de franqueado das vendas antigas (Q490), rateado pela quantidade vezes o maior entre o preço praticado e o sugerido), `margin` e `margin_pct` (nulo sem vendas). Devoluções do mês descontam pelo item devolvido, e a comissão e o crédito devolvidos saem na proporção da quantidade devolvida de cada item.",
        response: `200
{ "data": { "establishment_id": "all", "month": "2026-11", "top_sales": [{ "emporio_product_id": "cl...", "name": "Milho", "base_unit": "quilograma", "quantity": 120, "sales": 600, "cost": 360, "variable_expenses": 30, "margin": 210, "margin_pct": 35 }], "top_margin": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/negative-sales",
        auth: "Sessão · emporio:read · só OWNER e ADMIN; `establishment_id=all` só sem vínculo (403 `FORBIDDEN`)",
        description: "Vendas concluídas do mês com margem negativa (F4b, Q105), da pior para a melhor: `net_amount` menos o custo dos itens menos o \"Vendeu, Pagou\" da venda (taxa de cartão inclusive), menos a comissão do vendedor e o crédito de franqueado das vendas antigas (Q490). Query: `establishment_id` (id ou `all`), `month`. Cada linha traz `sale_id` e `sale_number` (o número da venda). `cause`: a venda que só fica negativa pela comissão ou pelo crédito sai sempre como `despesas_da_venda`, mesmo com custo provisório, desconto ou taxa de cartão. Nas demais, vale a primeira: `custo_provisorio`, `preco_abaixo_do_custo`, `desconto`, `taxa_cartao`, `despesas_da_venda`.",
        response: `200
{ "data": [{ "sale_id": "cl...", "sale_number": 123, "sold_at": "2026-11-05T15:00:00.000Z", "establishment_name": "Loja Centro", "net_amount": 90, "margin": -12.5, "cause": "preco_abaixo_do_custo" }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/reports/sales",
        auth: "Sessão · emporio:read · Gestor da loja, Gerente geral e Dono (o Vendedor e o Caixa recebem 403); o Gestor só as lojas dele (404 `establishment_id` nas outras)",
        description: "Relatório de vendas (entrega 3), calculado na leitura. Query: `from` e `to` (AAAA-MM-DD, os dois inclusivos, dia de Brasília, até 366 dias; 422 em `from` ou `to`), `establishment_id` opcional (ausente: todas as lojas não arquivadas que o ator vê). `por_vendedor` e `por_loja` por total decrescente: `sales_count` conta as vendas concluídas, sem a venda nova da troca; `total` soma o líquido delas (a da troca inclusa) menos o devolvido no período, que vai ao vendedor e à loja da venda original e pode deixar o total negativo; `average_ticket` é o total dividido pela quantidade (nulo sem vendas). Venda sem vendedor sai em `seller_user_id: null`, \"Sem vendedor\". `por_produto`: quantidade na unidade-base e total, líquidos de devolução, por total. `parados` (C139): produto não arquivado com preço na loja, saldo maior que zero hoje e nenhuma venda concluída nela no período, uma linha por produto e loja. Além de `emporio_product_id`, `name`, `establishment_id` e `establishment_name`, cada linha traz (aditivo) `quantity` (saldo de hoje), `base_unit` (a unidade-base da `quantity`), `last_sale_at` (a venda concluída mais recente da loja até o fim do período, ou nulo), `days_without_sale` (de `last_sale_at` até o menor entre `to` e hoje; nulo se nunca vendeu), `last_purchase_at` (a compra não cancelada mais recente na loja, ou nulo), `unit_cost` (custo médio) e `capital` (`quantity` x `unit_cost`; nulo sem custo). `by_origin` (desde 09/11/2026, no topo e dentro de cada item de `por_loja`): sempre as duas origens, `balcao` e `ecommerce`, com `count` (sem a venda nova da troca), `net` (o líquido, já com o devolvido descontado como no total), `freight` (frete cobrado, fora do líquido) e `share_pct` (participação no líquido, 2 casas; 0 quando o total é zero). `pix_by_account` (desde 13/11/2026, no topo e dentro de cada item de `por_loja`): o PIX recebido por conta nas mesmas vendas concluídas, `bank_account_id`, `name`, `count` (pagamentos) e `amount`, do maior valor para o menor, sem descontar devolução. `por_dia` (desde 27/11/2026): todo dia do período, zero incluído, com `date` e `total` (a venda no dia dela menos a devolução no dia dela; a soma é o total do período). `format=csv` (desde 27/11/2026) devolve a planilha em português do Brasil (`;`, vírgula decimal, BOM, `text/csv`) e exige `relatorio`: `vendedores` (Vendedor, Vendas, Total, Ticket médio) ou `parados` (Produto, Loja, Estoque, Última venda, Dias sem vender, Última compra, Custo unitário, Capital parado); `format=csv` sem `relatorio` válido: 422 em `relatorio`; `format` fora de `json` e `csv`: 422 em `format`. Onda C: `por_vendedor` é pelo cadastro de vendedores: cada linha traz `seller_id` (nulo em \"Sem vendedor\"), `seller_user_id` (alias depreciado, com o mesmo valor de `seller_id`, não é mais o id do usuário), `commission` (a comissão gerada no período: das vendas menos a das devoluções) e a venda de franqueado NÃO entra nessa lista. `por_franqueado` (novo) lista as vendas de franqueado: `franchisee_id`, `name`, `sales_count`, `total` (líquido de devolução) e `credit` (o crédito do franqueado do período, líquido de devolução). `por_loja`, `por_dia` e `by_origin` continuam somando todas as vendas. O CSV `relatorio=vendedores` ganhou a coluna Comissão (Vendedor, Vendas, Total, Ticket médio, Comissão).",
        response: `200
{ "data": { "periodo": { "from": "2026-11-01", "to": "2026-11-05" }, "lojas": [{ "id": "cl...", "name": "Loja Centro" }], "por_vendedor": [{ "seller_user_id": "cl...", "name": "Ana", "sales_count": 3, "total": 60, "average_ticket": 20 }], "por_produto": [{ "emporio_product_id": "cl...", "name": "Milho", "base_unit": "quilograma", "quantity": 8, "total": 80 }], "parados": [{ "emporio_product_id": "cl...", "name": "Sal mineral", "establishment_id": "cl...", "establishment_name": "Loja Centro", "quantity": 12, "base_unit": "quilograma", "last_sale_at": "2026-09-30T15:00:00.000Z", "days_without_sale": 31, "last_purchase_at": "2026-09-01T12:00:00.000Z", "unit_cost": 4, "capital": 48 }], "por_loja": [{ "establishment_id": "cl...", "name": "Loja Centro", "sales_count": 3, "total": 60, "average_ticket": 20, "by_origin": [{ "origin": "balcao", "count": 3, "net": 60, "freight": 0, "share_pct": 100 }, { "origin": "ecommerce", "count": 0, "net": 0, "freight": 0, "share_pct": 0 }] }], "by_origin": [{ "origin": "balcao", "count": 3, "net": 60, "freight": 0, "share_pct": 100 }, { "origin": "ecommerce", "count": 0, "net": 0, "freight": 0, "share_pct": 0 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/reports/sales/comparison",
        auth: "Sessão · emporio:read · as mesmas pessoas e lojas do relatório de vendas (o Vendedor e o Caixa recebem 403)",
        description: "O total de vendas do período e o do mesmo trecho do mês anterior (desde 27/11/2026), pela mesma conta do relatório de vendas: o líquido das vendas concluídas menos o devolvido no período. Query: `from` e `to` (AAAA-MM-DD, até 366 dias; 422 em `from` ou `to`) e `establishment_id` opcional. O período anterior é o mesmo trecho do mês anterior, com o dia limitado ao último dia daquele mês (31/03 volta para 28/02 ou 29/02). `variacao_pct` é nulo quando o período anterior não teve venda.",
        response: `200
{ "data": { "atual": { "from": "2026-11-01", "to": "2026-11-27", "total": 1080 }, "anterior": { "from": "2026-10-01", "to": "2026-10-27", "total": 1000 }, "variacao_pct": 8 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/stores",
        auth: "Sessão · emporio:read · quem tem a permissão do Gestor da loja ou a do Dinheiro (o Vendedor e o Caixa: 403); quem alcança só algumas lojas vê só elas",
        description: "O resultado do mês loja por loja (desde 27/11/2026), no formato de `stores` da visão `all` do Resultado, mais a soma. Query: `month` (AAAA-MM; 422 em `month`), `establishment_id` opcional (uma loja do alcance, ou `all`; fora do alcance: 404), `company_id` opcional (desde 03/12/2026, só sem loja ou com `all`: só as lojas da empresa, e quem tem vínculo com algumas lojas recebe 403 como na visão `all`; com loja específica: 422 `company_id`; empresa inexistente: 404 `company_id`) e `format` (`json`, padrão, ou `csv`: a planilha com Loja, Vendas, Margem, Despesas fixas, Perdas e Resultado, mais a linha Total; outro valor: 422 em `format`). Sem `establishment_id`, ou com `all`, vêm todas as lojas do alcance de quem pede: quem tem vínculo com algumas lojas não recebe 403. A loja arquivada com movimento no mês entra na lista e no `total`, e cada loja traz `archived` (a planilha não marca). No mês fechado, a arquivada que o retrato não traz fica fora. `losses` inclui a diferença das sangrias e malotes confirmados no mês (`losses_detail.handover_differences` no Resultado). `total` soma `sales`, `margin`, `fixed_expenses`, `losses` e `result`; `margin_pct` é a margem total sobre as vendas totais, com 1 casa, nulo sem vendas. Cada loja traz `commissions` (`sellers` e `franchisees`, Onda C; `franchisees` é só o crédito das vendas antigas da Q490), já dentro de `margin` e `result`. `frozen` lista as lojas do quadro lidas do retrato do fechamento (`establishment_id`, `close_id`, `closed_at`, `closed_by`), no formato do Resultado; vazio antes do fechamento. A planilha não muda.",
        response: `200
{ "data": { "month": "2026-11", "lojas": [{ "establishment_id": "cl...", "name": "Loja Centro", "sales": 12000, "margin": 6000, "margin_pct": 50, "losses": 40, "fixed_expenses": 1500, "result": 4460, "archived": false }], "total": { "sales": 12000, "margin": 6000, "margin_pct": 50, "fixed_expenses": 1500, "losses": 40, "result": 4460 }, "frozen": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/items",
        auth: "Sessão · emporio:read · quem tem a permissão do Gestor da loja ou a do Dinheiro (o Vendedor e o Caixa: 403); quem alcança só algumas lojas vê só elas",
        description: "O resultado por item do período (Entrega 7b, C128 a C131), por produto ou por categoria, no período livre de até 366 dias. Query: `from` e `to` (AAAA-MM-DD; 422 em `from` ou `to`), `establishment_id` e `company_id` opcionais (loja ou empresa fora do alcance: 404 no próprio campo), `group_by` (`produto`, padrão, ou `categoria`; 422 em `group_by`) e os filtros `emporio_product_id`, `category_id`, `brand` (sem diferença de caixa), `product_search` (trecho do nome do produto, sem diferença de caixa; vazio é sem filtro; acima de 80 caracteres: 422 em `product_search`; vale depois do rateio da despesa, e o total e as participações são só dos itens que sobraram), `supplier_id` (os produtos com ao menos uma compra não cancelada dele; inexistente: 404), `customer_id` e `seller_id` (o vendedor do cadastro, desde a Onda C; pela venda, e na devolução pela venda original); `seller_user_id` segue aceito como apelido antigo (o usuário ligado ao vendedor). `opcoes.vendedores` traz os vendedores do cadastro (`id` é o `seller_id`). A despesa da venda (o \"Vendeu, Pagou\", a taxa do cartão e o frete pago ligado à venda) é repartida pelo valor dos itens da venda antes de qualquer filtro; a comissão do vendedor (rateada pelo valor de cada item) e o crédito de franqueado das vendas antigas (Q490, rateado pela quantidade vezes o maior entre o preço praticado e o sugerido) entram em `variavel` (e reduzem `contribuicao`); a comissão e o crédito devolvidos no período saem na proporção da quantidade devolvida de cada item e entram negativos em `variavel`. Cada item traz `quantity`, `preco_medio`, `bruto`, `desconto`, `devolvido`, `vendido` (bruto menos desconto menos devolvido), `deducoes`, `receita_liquida`, `cmv`, `lucro_bruto`, `variavel`, `contribuicao`, `markup_fator`, `markup_pct`, `margem_bruta_pct`, `margem_contribuicao_pct` e as participações `part_vendido_pct`, `part_lucro_bruto_pct` e `part_contribuicao_pct` (nulas sem base positiva); os índices nascem depois da soma, e `total` recalcula do mesmo jeito. Informação ausente não é zero: sem dedução cadastrada, `deducoes` vem nulo, `receita_liquida` é igual ao `vendido` e `sem_deducoes` vem `true`. Por produto, `replacement` é a última compra não cancelada em alguma loja do escopo (`unit_cost` com o frete rateado, `date`, `purchase_id`, `supplier_name`, `establishment_name`, `source`), nulo sem compra, ao lado de `unit_cost_frozen` (o CMV por unidade vendida). `gaps` lista `deducao_nao_informada`, `custo_estimado`, `custo_ausente`, `variaveis_nao_rateadas` (despesas variáveis do período que não são de uma venda, com `count` e `total`) e `mes_fechado`. `opcoes` traz `categorias`, `marcas`, `fornecedores`, `vendedores` e `clientes` do escopo, para os filtros. Só leitura.",
        response: `200
{ "data": { "periodo": { "from": "2026-11-01", "to": "2026-11-30" }, "group_by": "produto", "itens": [{ "id": "cl...", "key": "cl...", "name": "Ração", "base_unit": "quilograma", "quantity": 1000, "preco_medio": 10, "bruto": 10000, "desconto": 0, "devolvido": 0, "vendido": 10000, "deducoes": 500, "receita_liquida": 9500, "cmv": 6000, "lucro_bruto": 3500, "variavel": 500, "contribuicao": 3000, "markup_fator": 1.6667, "markup_pct": 66.67, "margem_bruta_pct": 35, "margem_contribuicao_pct": 30, "part_vendido_pct": 100, "part_lucro_bruto_pct": 100, "part_contribuicao_pct": 100, "sem_deducoes": false, "custo_estimado": false, "custo_ausente": false, "replacement": { "unit_cost": 6.5, "date": "2026-11-20", "purchase_id": "cl...", "supplier_name": "Fornecedor", "establishment_name": "Loja Centro", "source": "ultima_compra" }, "unit_cost_frozen": 6 }], "total": { "key": "total", "vendido": 10000, "contribuicao": 3000 }, "sem_deducoes": false, "gaps": [], "opcoes": { "categorias": [], "marcas": [], "fornecedores": [], "vendedores": [], "clientes": [] } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/dre",
        auth: "Sessão · emporio:read · quem tem a permissão do Gestor da loja ou a do Dinheiro; `scope` consolidada ou empresa só para quem alcança todas as lojas (403 em `scope`), loja só para quem vê a loja (404 em `id`)",
        description: "A DRE do período (Entrega 7a, C123). Query: `scope` (`consolidada`, `empresa` ou `loja`; 422 em `scope`), `id` (a empresa ou a loja; 404 em `id`), `from` e `to` (AAAA-MM, de 1 a 12 meses; 422 em `from` ou `to`) e `regime` (`competencia` ou `caixa`; 422 em `regime`). Caixa (C124): o dinheiro que entrou e saiu, lido do extrato das contas e gavetas da empresa, em `lines` com as chaves `entradas_vendas`, `recebimentos_prazo`, `outras_entradas`, `pagamento_mercadorias`, `despesas_variaveis_pagas`, `despesas_fixas_pagas`, `sem_classificacao`, `financeiras`, `tributos`, `outras_saidas`, `resultado_caixa` e `entre_empresas` (esta última aparece mas fica fora do resultado); `pct` sobre o total das entradas (nulo se zero), `markup` nulo, sem CMV nem dedução, sempre lido na hora; origem sem mapa vai para outras entradas ou saídas com a lacuna `origem_nao_mapeada`. Competência: as 22 linhas do documento em `lines` (`key`, `label`, `amount`, `pct` sobre o valor vendido), nas despesas com os subcentros em `cost_centers` (o pai, depois as folhas). Linhas de despesa trazem o valor positivo; `resultado_financeiro` é assinado. Informação ausente não é zero: sem dedução cadastrada, `deducoes` vem com `amount` nulo e as linhas seguintes com `sem_deducoes: true`; com o regime `nao_informado`, `lucro_liquido` vem nulo. `markup` traz o fator e o percentual (nulos sem CMV). `gaps` lista as lacunas (`sem_classificacao`, `custo_estimado`, `perda_sem_custo`, `deducao_nao_informada`, `regime_nao_informado`, `mes_fechado_antes_da_dre`, `tributos_nao_lancados` (regime com tributo sobre o lucro e nenhum tributo lançado no período), `receitas_sem_classificacao` (receita no Receitas a classificar ou sem centro, somada na linha própria da DRE, com `count` e `total`) e, só na consolidada, `lancamentos_sem_empresa`, com `count` e `total` dos lançamentos sem loja e sem empresa, que ficam fora das linhas). Na competência, as lojas arquivadas entram na empresa e na consolidada. O mês com o resultado fechado lê os fatos gravados no retrato (`dre.versao 2`); retrato de antes da DRE sai calculado agora, com a lacuna. A DRE conta todas as despesas pelo subcentro; o quadro da aba Resultado conta só as fixas. Onda C: na competência, a comissão do vendedor e o crédito do franqueado da venda feita em 15/12/2026 (`franchisee_credit_charged` falso) entram em `despesas_variaveis` como o subcentro `comissoes` (\"Comissões\"), na data da venda, líquidos de devolução; o crédito das vendas da regra de hoje (Q504) é repasse e fica fora da DRE. No caixa, o pagamento de comissão (`pagamento_comissao`) aparece em `despesas_variaveis_pagas`, e o de crédito de franqueado (`pagamento_franqueado`) volta para `outras`, porque o saldo mistura vendas das duas regras. Mês fechado antes da Onda C lê comissão zero.",
        response: `200
{ "data": { "scope": "empresa", "from": "2026-11", "to": "2026-11", "regime": "competencia", "lines": [{ "key": "valor_vendido", "label": "Valor vendido", "amount": 10000, "pct": 100 }, { "key": "deducoes", "label": "(-) Deduções sobre a venda", "amount": 500, "pct": 5 }, { "key": "despesas_fixas", "label": "(-) Despesas fixas", "amount": 800, "pct": 8, "cost_centers": [{ "id": "cl...", "name": "Aluguel", "parent_name": "Ocupação", "amount": 800 }] }], "markup": { "factor": 1.6667, "pct": 66.67 }, "gaps": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/dre/comparison",
        auth: "Sessão · emporio:read · as mesmas pessoas e escopos da DRE, valendo para cada lado (no lado comparado, a recusa de escopo vem em `compare_scope`, e a de loja ou empresa inexistente em `compare_id`)",
        description: "A DRE da base contra outra, mês a mês (Entrega 7b, C133 e Q438). Query: os filtros da DRE (`scope`, `id`, `from`, `to`, `regime`) mais `compare` (422 em `compare`): `periodo_anterior` (o mesmo número de meses, logo antes), `ano_anterior` (os mesmos meses, 12 antes), `periodo` (`compare_from` e `compare_to` livres, de 1 a 12 meses; 422 nesses campos), `safra` (`harvest_id`: os meses do início ao fim da safra; mais de 12 meses recusa 422 em `harvest_id`; safra inexistente, 404) ou `escopo` (os mesmos meses com outro `compare_scope` e `compare_id`). Devolve `base` e `comparado` (cada um uma DRE completa), `comparado_rotulo` (texto curto do que foi comparado) e `linhas`, na ordem da base (a linha que só existe de um lado traz o outro lado nulo), cada uma com `key`, `label`, `base`, `comparado`, `var_valor` (base menos comparado), `var_pct` (a variação sobre o valor absoluto do comparado, nula com comparado zero) e `var_pp` (pontos percentuais, só onde há `pct` dos dois lados). Informação ausente não é zero: lado nulo (\"não informado\") dá variação nula. `markup_var_pp` é o markup percentual da base menos o do comparado. `avisos`: `periodo_incompleto_base` e `periodo_incompleto_comparado` (o período vai até o mês em curso de Brasília ou depois), `safra_arredondada` (a safra não começa no dia 1 ou não termina no último dia, e a comparação conta os meses inteiros que ela toca) e `base_zero` (alguma linha tem base com valor e comparado zero). Só leitura.",
        response: `200
{ "data": { "base": { "scope": "empresa", "from": "2026-11", "to": "2026-11", "regime": "competencia", "lines": [], "markup": { "factor": 1.6667, "pct": 66.67 }, "gaps": [] }, "comparado": { "scope": "empresa", "from": "2026-10", "to": "2026-10", "regime": "competencia", "lines": [], "markup": { "factor": 1.5, "pct": 50 }, "gaps": [] }, "comparado_rotulo": "Período anterior: 10/2026", "linhas": [{ "key": "valor_vendido", "label": "Valor vendido", "base": 1200, "comparado": 1000, "var_valor": 200, "var_pct": 20, "var_pp": null }], "markup_var_pp": 16.67, "avisos": [{ "key": "periodo_incompleto_base", "message": "O período base inclui o mês em curso: os números ainda estão incompletos." }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/break-even",
        auth: "Sessão · emporio:read · as mesmas pessoas e escopos da DRE (quem vê só uma loja recebe 403 na consolidada e na empresa)",
        description: "O equilíbrio e o lucro desejado de um mês (Entrega 7c, C135 a C137), sobre a DRE de competência do mesmo escopo. Query: `scope` (consolidada, empresa ou loja), `id` (empresa ou loja), `month` (AAAA-MM; 422 em `month`) e, opcionais, `complement` e `target_amount` (reais, de zero para cima, até 2 casas; 422 no próprio campo) e `target_pct` (entre 0 e 100, sem incluir os dois, até 2 casas; 422 em `target_pct`). Nada é gravado e o complemento não entra em linha da DRE. `status` é `ok` ou `sem_margem` (receita ou contribuição não positiva: os valores calculados vêm nulos, com `message`). `break_even` é (despesas fixas + complemento) x receita líquida / contribuição; `remaining` é o que falta vender. `target` aparece quando há objetivo: `required` é a receita líquida para o objetivo (antes dos tributos), `driver` diz se o valor ou o percentual manda, e `status` `inalcancavel` (com `message`) quando a margem não comporta o percentual. `days` traz os dias comerciais do mês e os restantes (hoje conta; só valem os feriados cadastrados, os gerais e, no escopo loja, os da loja). `daily.status` é `ok` (com `need`, o quanto vender por dia), `mes_encerrado`, `sem_dias`, `atingido` ou `sem_margem`. `avisos`: `deducao_nao_informada`, `regime_nao_informado`, `sem_classificacao`, `receitas_sem_classificacao` ('R$ X em receitas sem classificação ficaram fora da receita e da margem deste cálculo.') e `mes_em_curso`.",
        response: `200
{ "data": { "status": "ok", "margin_pct": 25, "break_even": 1600000, "remaining": 600000, "target": { "amount": 100000, "pct": null, "required": 2000000, "remaining": 1000000, "driver": "valor", "status": "ok" }, "scope": "empresa", "id": "cl...", "month": "2026-12", "fixed_expenses": 180000, "complement": 220000, "net_revenue": 1000000, "contribution": 250000, "sem_deducoes": false, "days": { "total": 22, "remaining": 20 }, "daily": { "status": "ok", "need": 50000 }, "avisos": [{ "key": "mes_em_curso", "message": "A margem é a realizada até hoje." }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/stock",
        auth: "Sessão · emporio:read · quem tem a permissão do Gestor da loja ou a do Dinheiro (o Vendedor e o Caixa: 403); quem alcança só algumas lojas vê só elas",
        description: "O estoque a custo, a cobertura e os produtos sem vendas (Entrega 7c, C138 e C139), no período livre de até 366 dias. Query: `from` e `to` (AAAA-MM-DD; 422 em `from` ou `to`), `establishment_id` e `company_id` opcionais (fora do alcance: 404 no próprio campo). O saldo é o de HOJE, pelas movimentações; vendas, CMV e lucro são do período, pela mesma apuração dos itens. Uma linha por loja e produto com saldo diferente de zero ou com venda no período: `quantity`, `unit_cost` (custo médio da loja), `custo_estimado`, `value` (`quantity` x `unit_cost`), `situacao` (`positivo`, `zerado`, `negativo` ou `custo_ausente`; saldo negativo e custo ausente trazem `value` nulo e ficam fora dos totais; zerado vale 0), `sold_qty` (líquida da devolução, unidade-base), `cmv`, `lucro_bruto`, `contribuicao`, `cmv_sobre_estoque` (vezes), `lucro_bruto_sobre_estoque_pct` e `contribuicao_sobre_estoque_pct` (nulos sem valor positivo), `daily_avg` (`sold_qty` / dias corridos do período, contados até hoje) e `coverage_days` (`quantity` / `daily_avg`, 1 casa; nulo sem média positiva ou sem saldo). `por_loja`, `por_empresa` e `total` somam `value`, `cmv`, `lucro_bruto` e `contribuicao`, recalculam os três índices depois de somar e contam `zerados`, `negativos` e `custo_ausente`. `value` do total vem nulo quando nenhuma linha do grupo tem valor (só saldo negativo ou custo ausente): nunca 0 no lugar; um grupo só de linhas `zerado` soma 0. O campo aditivo `cmv_fora_do_valor` soma, em reais, o CMV do período das linhas com `value` nulo, que ficam fora do `cmv` do total. `sem_vendas` é a lista do `parados` do relatório de vendas, cada item com `base_unit`, a unidade-base da `quantity`. `gaps` traz as do estoque `estoque_custo_ausente`, `estoque_negativo` e `estoque_custo_estimado` (contagens de linhas), as da apuração dos itens com as chaves delas (`custo_ausente` e `custo_estimado`, de itens vendidos; `deducao_nao_informada`), `maquinas_usadas_fora` (só com máquina usada vendida no período: ela fica fora das linhas e dos totais; `count` são as máquinas e a `message` traz o CMV delas) e `saldo_de_hoje`, sem chave repetida. Nada é gravado. O material de uso e consumo fica fora das linhas e dos totais, e `sem_vendas` só traz produto do tipo `venda`.",
        response: `200
{ "data": { "periodo": { "from": "2026-11-01", "to": "2026-11-30" }, "linhas": [{ "establishment_id": "cl...", "establishment_name": "Loja Centro", "company_id": "cl...", "emporio_product_id": "cl...", "name": "Ração", "base_unit": "quilograma", "quantity": 10, "unit_cost": 5, "custo_estimado": false, "value": 50, "situacao": "positivo", "sold_qty": 30, "cmv": 100, "lucro_bruto": 40, "contribuicao": 30, "cmv_sobre_estoque": 2, "lucro_bruto_sobre_estoque_pct": 80, "contribuicao_sobre_estoque_pct": 60, "daily_avg": 1, "coverage_days": 10 }], "por_loja": [], "por_empresa": [], "total": { "value": 50, "cmv": 100, "lucro_bruto": 40, "contribuicao": 30, "cmv_fora_do_valor": 0, "cmv_sobre_estoque": 2, "lucro_bruto_sobre_estoque_pct": 80, "contribuicao_sobre_estoque_pct": 60, "zerados": 0, "negativos": 0, "custo_ausente": 0 }, "sem_vendas": [{ "emporio_product_id": "cl...", "name": "Sal mineral", "establishment_id": "cl...", "establishment_name": "Loja Centro", "quantity": 12, "base_unit": "quilograma", "last_sale_at": null, "days_without_sale": null, "last_purchase_at": null, "unit_cost": 4, "capital": 48 }], "gaps": [{ "key": "saldo_de_hoje", "message": "O estoque é o de hoje; vendas e CMV são do período." }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/result/dre/origin",
        auth: "Sessão · emporio:read · as mesmas pessoas e escopos da DRE",
        description: "O que forma uma linha da DRE (Entrega 7a, C125), no máximo 500 itens no total (`total_count` diz quantos existem e `truncated` avisa do corte). Query: os mesmos filtros da DRE mais `line` (a `key` de uma linha de valor do regime pedido; as linhas de resultado calculado e as chaves do outro regime recusam com 422 em `line`) e `cost_center_id` opcional (só os itens daquele subcentro). No regime `caixa`, cada item é uma linha de dinheiro do extrato (`kind` `movimento` ou `cartao`), com o `amount` no sinal da linha e o `href` da venda ou do lançamento que a baixa pagou. Em competência, cada item traz `kind` (`venda`, `devolucao`, `lancamento`, `conferencia`, `entrega`, `perda` ou `transferencia`), `id`, `date`, `description`, `amount` e `href` (a tela da venda, da devolução, que é a venda, ou do lançamento; nulo para entrega, conferência, perda e transferência, que não têm tela própria). `total_count` e `truncated` dizem se a lista foi cortada. Vendas, devoluções e perdas são lidas na hora, mesmo em mês fechado; os lançamentos seguem o retrato.",
        response: `200
{ "data": { "line": "despesas_fixas", "items": [{ "kind": "lancamento", "id": "cl...", "date": "2026-11-10", "description": "Aluguel (Aluguel)", "amount": 800, "href": "/emporio/financeiro/lancamentos/cl..." }], "total_count": 1, "truncated": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/reports/abc",
        auth: "Sessão · emporio:read · as mesmas pessoas e lojas do relatório de vendas; `measure=profit` e `measure=contribution` exigem a permissão do Resultado (senão 403 em `measure`)",
        description: "Curva ABC de produtos ou de clientes, lida das linhas apuradas dos itens (Entrega 7b, C132 e A21): os mesmos números do resultado por item (`GET /api/v1/emporio/result/items`), com o mesmo período, as mesmas lojas e as mesmas vendas concluídas (a nova da troca inclusa); a devolução do período entra como linha negativa no produto e no cliente da venda ORIGINAL. Query: `from` e `to` (AAAA-MM-DD, até 366 dias; 422 em `from` ou `to`), `establishment_id` opcional, `kind` (`products` ou `customers`; 422 em `kind`) e `measure` (422 em `measure`): `revenue`, o vendido (bruto menos desconto menos devolvido, sem frete nem crédito do franqueado); `profit`, o lucro bruto (vendido menos a dedução sobre a venda da empresa, quando informada, menos o CMV, com o custo devolvido saindo junto); ou `contribution`, o lucro bruto menos a despesa variável da venda (com a comissão do vendedor e o crédito de franqueado das vendas antigas, como no resultado por item). `profit` e `contribution` exigem a permissão do Resultado. `itens` vem da maior medida para a menor (empate por nome), com `posicao`, `amount`, `share_pct`, `cumulative_pct` e `classe`: A enquanto o acumulado ANTES do item é menor que o limite A da soma dos itens positivos, B enquanto menor que o limite B, C depois (o item que cruza o corte fica na classe de cima); o item com medida zero ou negativa vai ao fim, na classe `N` (\"Zero ou negativo\"), fora do acumulado e da participação. Os limites vêm das configurações (`abc_limit_a` e `abc_limit_b`, 80 e 95 sem elas) e voltam em `limits: { a, b }`; `sem_deducoes` é verdadeiro quando alguma linha ficou sem dedução informada (o lucro sai sem dedução nela). `classes` resume A, B e C (`count`, `amount`, `share_pct`), e a N só entra, no fim, quando há ao menos um item nela e vem vazio quando o `total` ou a base positiva é zero. Produtos trazem `quantity` e `base_unit`; clientes trazem `sales_count` (sem a venda nova da troca) e `fora_da_curva` (`label`, `amount`, `sales_count`): o Consumidor final e as vendas sem cliente, que não entram nos itens. Fora do faturamento, `cost_estimated` marca custo estimado ou provisório e `cost_missing` marca linha sem custo (entra como zero). `format=csv` (desde 27/11/2026) devolve a planilha (`;`, vírgula decimal, BOM, `text/csv`) com Classe, Nome, Valor, % e % acumulado, na mesma medida (a classe N incluída); `format` fora de `json` e `csv`: 422 em `format`.",
        response: `200
{ "data": { "periodo": { "from": "2026-11-01", "to": "2026-11-30" }, "kind": "products", "measure": "profit", "total": 3500, "classes": [{ "classe": "A", "count": 2, "amount": 2800, "share_pct": 80 }, { "classe": "B", "count": 2, "amount": 560, "share_pct": 16 }, { "classe": "C", "count": 1, "amount": 140, "share_pct": 4 }, { "classe": "N", "count": 1, "amount": 0, "share_pct": 0 }], "itens": [{ "posicao": 1, "id": "cl...", "name": "Milho", "quantity": 500, "base_unit": "quilograma", "amount": 1750, "share_pct": 50, "cumulative_pct": 50, "classe": "A", "cost_estimated": false, "cost_missing": false }], "limits": { "a": 80, "b": 95 }, "sem_deducoes": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/bank-accounts",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Financeiro e Gestor · com `?establishment_id=` (aqui o Vendedor da loja também lê)",
        description: "Contas bancárias do Empório com o saldo (soma dos movimentos) e as lojas que a usam como conta PIX (`pix_establishment_ids`). Desde 13/11/2026: `document` (CNPJ sem pontuação, aceita o alfanumérico, ou nulo), `beneficiary` (favorecido), `receives_pix` (false = a conta não recebe PIX e fica fora da lista do PIX), `pix_all_establishments` (true = vale para o PIX de todas as lojas) e `pix_available_establishment_ids` (as lojas onde vale; vazio quando vale em todas). `incluir_arquivados=1` traz as arquivadas. Cada conta traz `all_stores` (`true` = aparece em todas as lojas, inclusive nas que forem criadas) e `stores` (`[{ id, name }]`, por nome; vazio quando `all_stores`). É só visão: não muda para onde vai o dinheiro das vendas. Com `?establishment_id=<loja>` a rota é outra leitura: o seletor de quem recebe (só `id`, `name` e `bank` das contas ativas da empresa da loja), que não é cortado pelas lojas marcadas.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Conta PIX", "bank": "Sicredi", "balance": 320.5, "archived_at": null, "pix_establishment_ids": ["cl..."], "document": "12345678000195", "beneficiary": "Agromax Ltda", "receives_pix": true, "pix_all_establishments": false, "pix_available_establishment_ids": ["cl..."], "all_stores": false, "stores": [{ "id": "cl...", "name": "Loja Centro" }] }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/bank-accounts",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Cadastra a conta. `name` obrigatório (422 `name`) e único na conta do cliente (409 `DUPLICATE_NAME`); `bank` opcional. `document`: CNPJ com ou sem máscara (aceita o alfanumérico), gravado sem pontuação; dígito verificador errado: 422 `document`; vazio grava nulo. `beneficiary`: até 120 letras (422 `beneficiary`). `receives_pix` (padrão true; com `false` as lojas não valem); `pix_all_establishments` (padrão true); com `false`, `establishment_ids` precisa de pelo menos uma loja existente (422 `establishment_ids`). A disponibilidade vale só para escolher conta de PIX na venda e no fiado. `company_id` (Documento Mestre, 30/11/2026): a empresa da conta, com as mesmas regras da loja (a única empresa ativa quando falta; 422 `COMPANY_REQUIRED` em `company_id` havendo mais de uma). A view traz `company_id`. O dinheiro não atravessa empresas: pagar despesa, transferir e receber fiado por PIX com conta de outra empresa da loja recusam com 409 `EMPRESAS_DIFERENTES`. `store_ids` (opcional): as lojas em que a conta aparece; ausente ou `null` = todas. Lista vazia: 422 `store_ids` (\"Marque pelo menos uma loja, ou escolha Todas as lojas.\"); loja inexistente, arquivada ou de empresa diferente da da conta: 422 `store_ids` (\"Só dá para marcar loja ativa da empresa desta conta.\").",
        request: `{ "name": "Conta PIX", "bank": "Sicredi", "document": "12.345.678/0001-95", "beneficiary": "Agromax Ltda", "pix_all_establishments": false, "establishment_ids": ["cl..."] }`,
        response: `201
{ "data": { "id": "cl...", "name": "Conta PIX", "balance": 0 }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/bank-accounts/:id",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Edita nome, banco, `document`, `beneficiary` e a disponibilidade para o PIX (`pix_all_establishments`, `establishment_ids`, que substitui o conjunto), ou arquiva (`archived: true`) e desarquiva. Nome repetido: 409 `DUPLICATE_NAME`. Tirar da lista uma loja que usa a conta como conta PIX: 422 `establishment_ids`, citando a loja. `receives_pix: false` tira a conta do PIX (apaga a lista); se ela é a conta PIX de uma loja ativa: 422 `receives_pix`, citando a loja. Mudar `company_id` de modo que uma maquininha com conta e uma forma não arquivada ligada a ela fiquem em empresas diferentes: 409 `EMPRESAS_DIFERENTES` em `company_id`, nada é gravado (deixe a maquininha sem conta antes). `store_ids`: ausente não mexe, `null` volta a todas as lojas e a lista substitui o conjunto, com as recusas do POST. As lojas são conferidas contra a empresa que a conta terá: trocar a empresa de uma conta restrita exige mandar `store_ids` junto. A mudança vai ao Histórico (\"Lojas desta conta\").",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-10-28T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/bank-accounts/:id/limits",
        auth: "Sessão · emporio:read · só OWNER e ADMIN (Dono e Gerente geral), como o cadastro da conta",
        description: "Os limites bancários (cheque especial) da conta por vigência (Entrega 4a, C34): o vigente primeiro, depois os futuros e os encerrados. Cada um traz `amount`, `starts_on`, `ends_on` (nulo: sem fim), `monthly_rate` (% ao mês, opcional), `notes` e `status` (`vigente`, `futuro` ou `encerrado`). Conta inexistente ou de outro tenant: 404 em `bank_account_id`. O limite só informa: não bloqueia pagamento nem transferência.",
        response: `200
{ "data": [{ "id": "cl...", "bank_account_id": "cl...", "amount": 2000, "starts_on": "2026-11-01", "ends_on": null, "monthly_rate": 8.5, "notes": null, "status": "vigente", "created_at": "2026-11-01T12:00:00.000Z" }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/bank-accounts/:id/limits",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Cria um limite. `amount` maior que zero (422 `amount`), `starts_on` obrigatório (422 `starts_on`), `ends_on` opcional (antes do início: 422 `ends_on`), `monthly_rate` (0 a 999,9999) e `notes` (até 300 caracteres) opcionais. Vigências da mesma conta não se sobrepõem, e um limite sem fim é um intervalo aberto: cruzar outro recusa com 409 `LIMIT_OVERLAP` em `starts_on`. Entra no Histórico como `limite_bancario.criar`. Conta de outro tenant: 404.",
        request: `{ "amount": 2000, "starts_on": "2026-11-01", "monthly_rate": 8.5 }`,
        response: `201
{ "data": { "id": "cl...", "amount": 2000, "starts_on": "2026-11-01", "ends_on": null, "status": "vigente" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/bank-accounts/:id/limits/:limitId",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Edita (`amount`, `starts_on`, `ends_on`, `monthly_rate`, `notes`; `null` limpa fim, taxa e observação) ou encerra (`encerrar: true`, com `ends_on` opcional: sem ele o fim é hoje em Brasília; misturar com outro campo: 422 `encerrar`). A mesma regra de sobreposição vale (409 `LIMIT_OVERLAP`). Não existe apagar. Histórico: `limite_bancario.editar` ou `limite_bancario.encerrar`. Conta ou limite inexistente, ou limite de outra conta: 404.",
        request: `{ "encerrar": true }`,
        response: `200
{ "data": { "id": "cl...", "ends_on": "2026-12-01", "status": "vigente" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/bank-accounts/:id/statement-imports",
        auth: "Sessão · emporio:read · Dono, Gerente geral e Financeiro",
        description: "As importações de extrato OFX da conta (Entrega 5, C43), da mais recente para a mais antiga: arquivo, formato, período, saldo que o banco informou e quantas linhas eram novas e quantas já tinham sido importadas. Conta inexistente ou de outro tenant: 404 em `bank_account_id`.",
        response: `200
{ "data": [{ "id": "cl...", "bank_account_id": "cl...", "file_name": "extrato-novembro.ofx", "format": "ofx1", "period_start": "2026-11-01", "period_end": "2026-11-15", "bank_balance": 3820.25, "bank_balance_on": "2026-11-15", "new_lines": 8, "repeated_lines": 0, "created_at": "2026-12-02T12:00:00.000Z" }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/bank-accounts/:id/statement-imports",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Importa um extrato OFX (1.x SGML ou 2.x XML) enviado como texto: o Tibé não guarda o arquivo, só as linhas e o resumo. Até 2 MB (422 `file`, `FILE_TOO_LARGE`). Arquivo inválido (sem a conta, sem transação, com valor, data ou identificador inválido, ou valor ou saldo com mais de 2 casas decimais) recusa o arquivo INTEIRO: 422 `INVALID_OFX` em `file`. O mesmo arquivo na mesma conta (inclusive dois envios simultâneos): 409 `IMPORT_REPEATED`. Um arquivo diferente que repete transações importa só as novas (`repeated_lines` diz quantas eram repetidas). A primeira importação grava o identificador da conta do banco (`BANKID:ACCTID`); depois, arquivo de outra conta: 422 `OFX_OTHER_ACCOUNT` em `file`. O saldo final (`LEDGERBAL`) vira um saldo informado de origem `ofx`, menos quando a data dele cai num mês fechado: as linhas entram, o saldo não é gravado (`bank_balance` e `bank_balance_on` vêm nulos) e a resposta traz `balance_skipped` (`balance_on` em AAAA-MM-DD, `bank_balance`, o do arquivo, e `message`, a frase para a tela); nos outros casos `balance_skipped` é nulo. A listagem não traz o campo. Nada cria lançamento nem movimento. Entra no Histórico como `conciliacao.importar`. Conta de outro tenant: 404.",
        request: `{ "file_name": "extrato-novembro.ofx", "content": "OFXHEADER:100\\n..." }`,
        response: `201
{ "data": { "id": "cl...", "file_name": "extrato-novembro.ofx", "format": "ofx1", "new_lines": 8, "repeated_lines": 0, "bank_balance": 3820.25, "bank_balance_on": "2026-11-15", "balance_skipped": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/received-invoices",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "As notas recebidas pelo XML da NF-e (Onda B1), da emissão mais recente para a mais antiga. Query opcional: `status` (`pendente`, `lancada` ou `descartada`; outro valor: 422 em `status`), `company_id`, `supplier_id`, `issued_from` e `issued_to` (`AAAA-MM-DD`, pelo dia de Brasília; inválida: 422 no próprio campo), `page`, `per_page` (20, 40, 80 ou 100) e `order` (`desc` padrão, `asc`). Cada linha traz o resumo (com `origin`, que diz de onde a nota veio: `xml_assinado`, `xml_sem_assinatura` ou `digitada`, e com `signature_official`, `signature_issuer` e `signature_accepted_by`, e com `document_kind`, `nfe`, `cte` ou `nfse`, pela chave: 50 caracteres é `nfse`, 44 com modelo 57 é `cte` e o resto é `nfe`), sem itens e nunca com o XML. O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois: na dúvida, consulte a chave no portal da NF-e. Gestor da loja, Vendedor e Caixa: 403.",
        response: `200
{ "data": [{ "id": "cl...", "number": 1234, "series": 1, "issued_at": "2026-11-10T13:30:00.000Z", "supplier": { "id": "cl...", "name": "Fornecedor Ficticio Ltda" }, "emitter_document": "11223344000155", "company": { "id": "cl...", "name": "Empresa Exemplo" }, "document_kind": "nfe", "total_invoice": 100, "status": "pendente", "discard_reason": null, "created_at": "2026-12-14T12:00:00.000Z", "origin": "xml_assinado", "signature_official": true, "signature_issuer": null, "signature_accepted_by": null }], "meta": { "total": 1, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Importa o XML de uma NF-e, de um CT-e ou de uma NFS-e nacional (nota de serviço) recebidos, enviado como texto (`file_name` terminando em `.xml` e `content`). O Tibé confere o arquivo, a assinatura, a autorização da Receita, a chave e o certificado de quem emitiu; a nota entra `pendente`, com itens e duplicatas, e o fornecedor é o do CNPJ ou do CPF do emitente (criado se não existir, pessoa física quando é CPF; nota de emitente CPF precisa do e-CPF do mesmo CPF ou do certificado da Secretaria da Fazenda; um fornecedor arquivado é reaproveitado, sem desarquivar). Nada cria compra, estoque nem lançamento. A resposta é a nota por inteiro, como o `GET` (com `document_kind` e a `suggestion` de cada item). Corpo acima de 2.000.000 bytes, contados enquanto se lê (com ou sem `Content-Length`): 422 `FILE_TOO_LARGE` em `file`. Recusas em `file` (422): `NFE_DTD`, `NFE_ILEGIVEL`, `NFE_SEM_ASSINATURA` (o arquivo não é o XML original do fornecedor: falta a assinatura da nota, como no XML remontado por site de consulta; `error.details.pode_aceitar` é `true`), `NFE_SEM_PROTOCOLO` (falta o protocolo de autorização), `NFE_MODELO`, `NFE_HOMOLOGACAO`, `NFE_NAO_AUTORIZADA`, `NFE_PROTOCOLO_OUTRA`, `NFE_CHAVE`, `NFE_ASSINATURA`, `NFE_CERTIFICADO` (certificado ilegível; grava `nota.recusada_certificado` no Histórico), `NFE_ASSINATURA_NAO_OFICIAL` (a assinatura confere com o certificado do próprio XML, mas a cadeia não fecha na ICP-Brasil, como numa cópia do FSist; `error.details` traz `emissor`, `autoridade` e `pode_aceitar: true`; também grava `nota.recusada_certificado` no Histórico, com o titular, a autoridade e o SHA-256 do arquivo), `NFE_CERTIFICADO_VENCIDO`, `NFE_CERTIFICADO_OUTRO`, `NFE_VALOR`, `NFE_OUTRO_CNPJ` (o CNPJ de destino não é de empresa nem de loja da conta; `error.details.empresas` traz só as empresas não arquivadas, em ordem de nome, cada uma com `nome` e `documento`, que é o CNPJ sem máscara ou `null` quando a empresa não tem CNPJ, e `error.details.lojas` traz as lojas ativas com CNPJ, com `nome` e `documento`), `NFE_CNPJ_EM_VARIAS_EMPRESAS` (o CNPJ é de lojas ativas de empresas diferentes; `error.details.lojas` traz `nome` e `empresa`) e `NFE_EMPRESA_ARQUIVADA`; `NFE_NAO_XML` em `file_name`. A mesma nota de novo (inclusive dois envios simultâneos): 409 `NFE_REPETIDA` com `error.details.id` da nota que já existe, menos quando o XML que chega é o original assinado de uma NF-e guardada como `xml_sem_assinatura`. Nesse caso (vale para a nota pendente, lançada ou descartada, mesmo lançada em mês já fechado) o Tibé compara documentos do emitente e do destinatário, protocolo, número, série, emissão, totais e, item a item, número, código, unidade, CFOP, quantidade e valor. Tudo igual: troca só o arquivo e a assinatura (`origin` passa a `xml_assinado`), mantém itens, duplicatas, compra, estoque, contas e situação, e responde 200 (não 201) com a nota e `replaced_original: true` (o campo só vem na troca). Entra no Histórico como `nota.trocar_xml`, com o SHA-256 do arquivo antes e depois. Alguma diferença: 409 `NFE_ORIGINAL_DIFERENTE` em `file`, \"O XML original não bate com a cópia guardada. A nota não foi trocada.\", com `error.details.id` e `error.details.differences` (`emitter_document`, `recipient_document`, `protocol`, `number`, `series`, `issued_at`, `totals.products`, `totals.freight`, `totals.insurance`, `totals.discount`, `totals.other`, `totals.ipi`, `totals.icms_st`, `totals.invoice`, `items` quando a quantidade de itens difere, ou `items[3].amount` e os demais campos do item, pelo `item_number` da nota guardada), e nada muda. As recusas de assinatura, certificado e empresa valem antes da troca, e o original de assinatura não oficial também precisa do aceite. Cópia sobre original, original sobre original e qualquer XML sobre nota digitada continuam `NFE_REPETIDA`. Outra importação em andamento que colidiu na gravação sem ser a mesma nota: 409 `NFE_CONFLITO` em `file` (é só enviar de novo). Mais de 30 tentativas em 10 minutos pelo mesmo usuário: 429 `RATE_LIMITED`. Reenviando com `aceitar_assinatura_nao_oficial: true` (só Dono, Gerente geral, Financeiro, Fiscal e Administrativo; quem não tem a permissão das notas recebe 403 e nada é gravado), a nota de cadeia fora da ICP-Brasil entra com `signature_official: false`, `signature_issuer` e `signature_accepted_by`; o aceite só afrouxa cadeia, validade e documento do certificado, e certificado vencido ou de outro CNPJ/CPF com cadeia oficial continua recusado. Reenviando com `aceitar_sem_assinatura: true` (mesma permissão; só vale com `true` de verdade), o arquivo sem assinatura entra com `origin: \"xml_sem_assinatura\"` e `signature_official: false`, mas só se o `protNFe` traz a mesma chave da nota e o status 100 ou 150: sem protocolo, nem com o aceite. Quando o XML traz, a nota guarda `operation_nature`, a transportadora (`carrier_name`, `carrier_document`, `freight_payer`) e `additional_info`; nada disso recusa o arquivo. Entra no Histórico como `nota.importar` (ou `nota.importar_assinatura_nao_oficial` com o aceite das não oficiais, ou `nota.importar_sem_assinatura` com o aceite do arquivo sem assinatura) e `fornecedor.cadastrar` quando o fornecedor é novo. O mesmo endpoint importa o CT-e 4.00 modelo 57 autorizado (a raiz do XML decide o leitor): a empresa é a do tomador (quem paga o frete) e o fornecedor é a transportadora; a nota entra `pendente`, com `document_kind: \"cte\"`, um item só (`supplier_code` `FRETE-CTE`, \"Frete, CT-e <número>\") e sem parcelas. Tomador que não é da conta: 422 `NFE_OUTRO_CNPJ` (as recusas de empresa e loja são as mesmas da NF-e). As recusas próprias do CT-e têm o prefixo `CTE_`, em `file` (422): `CTE_ILEGIVEL`, `CTE_SEM_ASSINATURA`, `CTE_SEM_PROTOCOLO`, `CTE_OS`, `CTE_VERSAO`, `CTE_MODELO`, `CTE_TIPO` (complementar, anulação, substituição ou simplificado), `CTE_HOMOLOGACAO`, `CTE_NAO_AUTORIZADO`, `CTE_PROTOCOLO_OUTRA`, `CTE_CHAVE`, `CTE_SEM_TOMADOR` e `CTE_VALOR`; as de tamanho, DOCTYPE, assinatura e certificado mantêm os códigos da NF-e, e `aceitar_assinatura_nao_oficial` vale igual. `aceitar_sem_assinatura` não vale para o CT-e. CT-e repetido: 409 `NFE_REPETIDA`. NFS-e do padrão nacional (Q573 a Q580): raiz `NFSe` no namespace `http://www.sped.fazenda.gov.br/nfse`. Não há protocolo: quem prova a nota é a assinatura do sistema nacional (certificado ICP-Brasil terminado em `.NFSE.GOV.BR`); a do prestador, dentro da DPS, não é conferida. Só entra a de produção, gerada pelo sistema nacional, na situação 100. A empresa é a do tomador e o fornecedor é o prestador; a nota entra `pendente`, com `document_kind: \"nfse\"`, `access_key` de 50 caracteres, um item só (`supplier_code` `SERVICO-<código do serviço>`), sem parcelas, e com o total igual ao valor líquido (descontos e retenções ficam em `total_discount`; o imposto retido não é lançado). Tomador que não é da conta: 422 `NFE_OUTRO_CNPJ`, e a frase começa com \"Quem tomou este serviço é\". Recusas próprias, em `file` (422): `NFSE_ILEGIVEL`, `NFSE_ESTRUTURA`, `NFSE_SEM_ASSINATURA` (XML remontado; sem `pode_aceitar`), `NFSE_CHAVE`, `NFSE_TESTE` (homologação), `NFSE_PREFEITURA` (gerada pelo sistema da prefeitura), `NFSE_SITUACAO` (situação diferente de 100), `NFSE_NUMERO` (número ou série que o Tibé não guarda), `NFSE_EMITENTE`, `NFSE_SEM_TOMADOR` e `NFSE_VALOR`; as de tamanho, DOCTYPE, assinatura e certificado mantêm os códigos da NF-e (`NFE_CERTIFICADO_OUTRO` quando o certificado oficial não é o do sistema nacional), e `aceitar_assinatura_nao_oficial` vale igual. `aceitar_sem_assinatura` não vale para a NFS-e. NFS-e repetida: 409 `NFE_REPETIDA`.",
        request: `{ "file_name": "nota-1234.xml", "content": "<?xml version=\\"1.0\\" encoding=\\"UTF-8\\"?><nfeProc>...</nfeProc>", "aceitar_sem_assinatura": false }`,
        response: `201
{ "data": { "id": "cl...", "number": 1234, "series": 1, "access_key": "35261111223344000155550010000012341123456786", "document_kind": "nfe", "status": "pendente", "origin": "xml_assinado", "operation_nature": "Venda de mercadoria", "carrier_name": "Transportadora Exemplo", "carrier_document": "11222333000181", "freight_payer": "emitente", "additional_info": null, "notes": null, "signature_official": true, "signature_issuer": null, "signature_accepted_by": null, "total_invoice": 100, "totals": { "products": 100, "freight": 0, "insurance": 0, "discount": 0, "other": 0, "ipi": 0, "icms_st": 0, "invoice": 100 }, "items": [{ "item_number": 1, "supplier_code": "P1", "description": "Produto de teste 1", "quantity": 1, "unit_price": 100, "amount": 100 }], "installments": [{ "number": "001", "due_date": "2026-12-10", "amount": 100 }], "supplier": { "id": "cl...", "name": "Fornecedor Ficticio Ltda" }, "imported_by": { "id": "cl...", "name": "Dono" }, "discarded_by": null, "file_name": "nota-1234.xml" }, "meta": {} }

200 (o XML original trocou a cópia sem assinatura)
{ "data": { "id": "cl...", "number": 1234, "status": "lancada", "origin": "xml_assinado", "signature_official": true, "replaced_original": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices/manual",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Guarda como `pendente` uma nota lançada à mão, a partir da nota impressa (sem o XML). Nada cria compra, estoque nem lançamento: o Lançar é o mesmo das notas por XML. Corpo (valores em reais): `access_key` (obrigatório; o Tibé normaliza e confere o dígito e o modelo 55), `company_id` (obrigatório; empresa da conta, não arquivada e com CNPJ), `issued_on` (obrigatório, `AAAA-MM-DD`, não futura, com mês e ano iguais aos da chave), `items` (obrigatório, de 1 a 200; cada item: `description`, `cfop` de 4 números, `unit` de até 6 caracteres, `quantity` maior que zero com até 4 casas, `unit_price` com até 10 casas, `amount` em reais, e opcionais `code`, `ncm` de 8 números e `ean`). Opcionais: `supplier_name` (só vale quando o CNPJ de quem vendeu ainda não é fornecedor da conta; se já é, o nome cadastrado prevalece), `emitter_document` (CNPJ ou CPF de quem vendeu; só na nota avulsa, de série 890 a 899, e lá obrigatório, porque a chave traz o CNPJ da Fazenda; fora dela é ignorado), `operation_nature` (até 60), `freight`, `discount` e `other_expenses` (do cabeçalho, de zero em diante; o Tibé rateia entre os itens), `total_invoice` (o total impresso, só para conferir), `installments` (cada parcela: `due_date` e `amount` maior que zero, `number` opcional; vazio quer dizer sem duplicatas) e, sem nenhum obrigatório, `carrier_name` (até 60), `carrier_document` (CNPJ ou CPF), `freight_payer` (`emitente`, `destinatario`, `terceiros`, `proprio_emitente`, `proprio_destinatario` ou `sem_frete`) e `notes` (a anotação, até 2000). Nunca envie `tenant_id`. Recusas 422, cada uma no campo que nomeia: `CHAVE_INVALIDA` e `NFE_MODELO` em `access_key`; `CHAVE_DE_NFSE` em `access_key` (chave de 50 é de nota de serviço: \"Nota de serviço não se lança aqui. Use Bipar nota, em Notas recebidas.\", e a rota é `received-invoices/manual-service`); `company_id` (empresa arquivada, ou sem CNPJ cadastrado); `supplier_name` (fornecedor novo sem nome); `emitter_document` (nota avulsa sem o documento de quem vendeu); `issued_on`, `operation_nature`, `freight`, `discount`, `other_expenses`, `carrier_name`, `carrier_document` (\"Este CNPJ ou CPF não é válido.\"), `freight_payer` e `notes`; `items` e `installments`, com a mensagem começando por `Item 2: ` ou `Parcela 1: `; `NFE_TOTAL_DIVERGENTE` em `total_invoice`; `NFE_PARCELAS_DIVERGENTES` em `installments` (as parcelas não somam o total da nota). Empresa inexistente ou de outro tenant: 404 em `company_id`. A mesma chave de novo, digitada ou importada por XML (inclusive dois envios simultâneos): 409 `NFE_REPETIDA` em `access_key`, com `error.details.id` da nota que já existe. Corpo acima de 200 KB: 422 `FILE_TOO_LARGE`. Quem não tem a permissão das notas: 403. A nota nasce com `origin: \"digitada\"`, `signature_official: false` e `protocol`, `file_name` e `additional_info` nulos. Entra no Histórico como `nota.digitar` e `fornecedor.cadastrar` quando o fornecedor é novo.",
        request: `{ "access_key": "35261111223344000155550010000012341123456786", "company_id": "cl...", "supplier_name": "Fornecedor Ficticio Ltda", "issued_on": "2026-11-10", "operation_nature": "Venda de mercadoria", "items": [{ "description": "Produto de teste 1", "cfop": "5102", "unit": "UN", "quantity": 2, "unit_price": 50, "amount": 100 }], "freight": 10, "total_invoice": 110, "installments": [{ "due_date": "2026-12-10", "amount": 110 }], "carrier_name": "Transportadora Exemplo", "carrier_document": "11.222.333/0001-81", "freight_payer": "emitente", "notes": "Nota entregue na loja" }`,
        response: `201
{ "data": { "id": "cl...", "number": 1234, "series": 1, "access_key": "35261111223344000155550010000012341123456786", "status": "pendente", "origin": "digitada", "signature_official": false, "protocol": null, "file_name": null, "additional_info": null, "operation_nature": "Venda de mercadoria", "carrier_name": "Transportadora Exemplo", "carrier_document": "11222333000181", "freight_payer": "emitente", "notes": "Nota entregue na loja", "total_invoice": 110, "supplier": { "id": "cl...", "name": "Fornecedor Ficticio Ltda" } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices/manual-service",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Guarda como `pendente` uma nota de serviço (NFS-e) pela chave de acesso bipada ou digitada, sem o XML (Q689). Nada cria compra, estoque nem lançamento: o Lançar é o mesmo das notas por XML. Corpo (valores em reais, datas `AAAA-MM-DD`): `access_key` (obrigatório; 50 caracteres, aceita espaços e pontos; o Tibé confere o dígito e o CNPJ ou CPF do prestador, que sai da chave), `company_id` (obrigatório; empresa da conta que tomou o serviço, não arquivada e com CNPJ), `issued_on` (obrigatório, não futura; o mês não é comparado com o da chave), `description` (obrigatória, até 2000 caracteres; o item guarda os 120 primeiros) e `service_amount` (obrigatório, o valor do serviço). Opcionais: `deductions` (descontos e retenções), `due_on` (o vencimento), `supplier_name` (texto de até 200; o formato é validado sempre, mas o valor só é usado quando o documento do prestador ainda não é fornecedor da conta, e aí é obrigatório) e `notes` (a anotação, até 2000). Nunca envie `tenant_id`. Recusas: `CHAVE_INVALIDA` (422 em `access_key`: \"Este código não é uma chave de nota de serviço (NFS-e).\" ou \"O CNPJ ou CPF de quem prestou o serviço, dentro da chave, não é válido.\"); `NFSE_NUMERO` (422 em `access_key`: número da nota maior do que o Tibé consegue guardar); `VALIDATION_ERROR` (422) em `company_id` (empresa não informada, arquivada ou sem CNPJ), `supplier_name` (\"Informe o nome do prestador: este CNPJ (ou CPF) ainda não está em Fornecedores.\" ou nome acima de 200 caracteres), `issued_on` (ausente, inválida ou \"A data de emissão não pode ser futura.\"), `description`, `service_amount` (não é valor em reais com até 2 casas, ou \"O valor líquido precisa ser maior que zero.\"), `deductions` (negativo ou inválido), `due_on` e `notes`. Empresa inexistente ou de outro tenant: 404 `NOT_FOUND` em `company_id`. A mesma chave de novo, digitada ou importada por XML (inclusive dois envios simultâneos): 409 `NFE_REPETIDA` em `access_key`, com `error.details.id` da nota que já existe. Outro envio que colidiu na gravação sem ser a mesma nota: 409 `NFE_CONFLITO` em `access_key` (é só enviar de novo). Quem não tem a permissão das notas: 403. A nota nasce com `origin: \"digitada\"`, `document_kind: \"nfse\"`, `series` 0, `signature_official: false`, `protocol` e `file_name` nulos, um item só (`supplier_code` `SERVICO`, quantidade 1), `total_products` igual ao valor do serviço, `total_discount` igual a `deductions`, total igual ao líquido (serviço menos descontos), uma parcela `001` pelo líquido só quando vem `due_on`, a loja sugerida pelo CNPJ da empresa e `additional_info` com a descrição e os valores. Entra no Histórico como `nota.digitar` e `fornecedor.cadastrar` quando o prestador é novo.",
        request: `{ "access_key": "35503082211222333000181000000000123426111234567891", "company_id": "cl...", "supplier_name": "Prestador Inventado Ltda", "issued_on": "2026-11-10", "description": "Manutenção do sistema de balanças", "service_amount": 500, "deductions": 20, "due_on": "2026-12-10" }`,
        response: `201
{ "data": { "id": "cl...", "number": 1234, "series": 0, "access_key": "35503082211222333000181000000000123426111234567891", "document_kind": "nfse", "status": "pendente", "origin": "digitada", "signature_official": false, "protocol": null, "file_name": null, "total_invoice": 480, "items": [{ "item_number": 1, "supplier_code": "SERVICO", "description": "Manutenção do sistema de balanças", "quantity": 1, "unit_price": 500, "amount": 500 }], "installments": [{ "number": "001", "due_date": "2026-12-10", "amount": 480 }], "supplier": { "id": "cl...", "name": "Prestador Inventado Ltda" } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/received-invoices/manual/supplier",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Para a tela da nota digitada: o fornecedor da conta que tem o CNPJ ou CPF de `?document=` (com ou sem máscara). Devolve `{ id, name }`, ou `data: null` quando ainda não existe (aí a nota pede o `supplier_name`). Fornecedor arquivado também é achado. Documento ausente ou inválido: 422 `VALIDATION_ERROR` em `document`. Só lê. Fornecedor de outro tenant nunca aparece. Gestor da loja, Vendedor e Caixa: 403.",
        response: `200
{ "data": { "id": "cl...", "name": "Fornecedor Ficticio Ltda" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/received-invoices/:id",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Muda a anotação da empresa na nota: `{ notes }`, texto de até 2000 caracteres ou `null`; vazio ou só espaço apaga (vira `null`). Vale em qualquer situação da nota (pendente, lançada ou descartada) e não mexe em compra, estoque, lançamento nem em dado nenhum do XML. `notes` ausente ou que não é texto: 422 em `notes`; acima de 2000 caracteres: 422 em `notes`. Nota inexistente ou de outro tenant: 404. Entra no Histórico como `nota.anotar` (\"Anotou na NF 123 de Fulano\" ou \"Apagou a anotação da NF 123 de Fulano\"). Devolve a nota por inteiro, como o `GET`.",
        request: `{ "notes": "Conferida com o pedido 88" }`,
        response: `200
{ "data": { "id": "cl...", "number": 1234, "status": "lancada", "notes": "Conferida com o pedido 88" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/received-invoices/:id",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Uma nota recebida por inteiro: `origin` (`xml_assinado`, `xml_sem_assinatura` ou `digitada`), totais, itens (`quantity` e `unit_price` como número), duplicatas, quem importou e, se descartada, quem, quando e o motivo. Traz também `operation_nature` (a natureza da operação), a transportadora (`carrier_name`, `carrier_document` só com dígitos e `freight_payer`, um de `emitente`, `destinatario`, `terceiros`, `proprio_emitente`, `proprio_destinatario` ou `sem_frete`), `additional_info` (as informações complementares do XML, só leitura, nula na NF-e digitada; na NFS-e, digitada ou por XML, traz a descrição e os valores do serviço) e `notes` (a anotação da própria empresa); todos podem ser `null`. `protocol` e `file_name` são `null` na nota digitada. Nunca devolve o XML. O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois: na dúvida, consulte a chave no portal da NF-e. Cada item traz `in_total` (false: o valor não compõe o total da nota) e, na pendente, `suggestion` (destino e ligação sugeridos pelo vínculo do fornecedor, depois pelo código de barras e depois pelo CFOP; `destination` é `mercadoria`, `materia_prima`, `despesa` ou `bonificacao`; na despesa, `consumption_class` `tributado` ou `st` é Uso e consumo e `null` é Outra despesa; `asks_consumption_class` `true` quer dizer que é Uso e consumo e a pessoa precisa escolher a classificação); na lançada, `chosen` (o que ficou gravado, com `destination` e `consumption_class`). `document_kind` é `nfe`, `cte` ou `nfse`; nos dois últimos a `suggestion` de destino é sempre `despesa`, sem `consumption_class`. A pendente traz `suggested_establishment_id` (a loja cujo CNPJ é o do destinatário, quando a nota foi reconhecida por ela; o Lançar já vem com essa loja). A lançada traz `launched_as` (compra, despesa ou compra_e_despesa) e `launch` (loja, quem lançou, a compra, as contas e `can_reopen`). Nota inexistente ou de outro tenant: 404. Na linha de Uso e consumo, `suggestion.emporio_product_id` e `presentation_id` apontam o material (pelo vínculo do fornecedor ou pelo código de barras; nulos sem material válido), e `chosen.product` e `chosen.presentation` trazem o que foi gravado.",
        response: `200
{ "data": { "id": "cl...", "number": 1234, "status": "pendente", "access_key": "35261111223344000155550010000012341123456786", "document_kind": "nfe", "origin": "xml_assinado", "protocol": "135260000000001", "operation_nature": "Venda de mercadoria", "carrier_name": null, "carrier_document": null, "freight_payer": null, "additional_info": null, "notes": "Conferida com o pedido", "authorized_at": "2026-11-10T13:31:00.000Z", "items": [], "installments": [], "discarded_by": null, "discarded_at": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/received-invoices/by-key/:chave",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Acha a nota pela chave de acesso, de 44 caracteres (NF-e e CT-e) ou de 50 (NFS-e), bipada ou digitada (com espaços, pontos ou minúscula: o Tibé normaliza). Devolve só `id` e `status`, em qualquer situação; a tela abre a nota pelo `id`. Só lê: não grava nada nem entra no Histórico. Chave que não passa no dígito: 422 `CHAVE_INVALIDA` (campo `chave`). Chave que ninguém importou nem digitou, ou de outro tenant: 404 `NOTA_NAO_ENCONTRADA`; na chave de 50, a tela abre então o formulário da nota de serviço (`POST received-invoices/manual-service`).",
        response: `200
{ "data": { "id": "cl...", "status": "pendente" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices/:id/discard",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Descarta uma nota `pendente`, com o motivo (3 a 500 caracteres): sem motivo, 422 em `reason` (\"Diga por que a nota não gera nada aqui.\"). Nota que não está pendente: 422 `NFE_SITUACAO`. Só muda a situação (`descartada`, quem, quando e o motivo): nada cria nem altera dinheiro. Entra no Histórico como `nota.descartar`. Nota de outro tenant: 404.",
        request: `{ "reason": "Compra feita por outro fornecedor" }`,
        response: `200
{ "data": { "id": "cl...", "status": "descartada", "discard_reason": "Compra feita por outro fornecedor", "discarded_by": { "id": "cl...", "name": "Dono" }, "discarded_at": "2026-12-14T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices/:id/reopen",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro; Fiscal e Administrativo na descartada e na lançada que eles lançaram",
        description: "Volta uma nota `descartada` para `pendente` (limpa o motivo, quem descartou e quando) ou uma nota `lancada` (só quando a compra que ela gerou está cancelada e toda conta dela está cancelada: senão 422 `NFE_GEROU_ATIVO`; volta limpando a loja, a compra, as contas e o destino de cada item, e o vínculo do fornecedor fica). Sem corpo. Fiscal ou Administrativo em nota lançada por outra pessoa: 403 `FORBIDDEN`. Nota pendente: 422 `NFE_SITUACAO`. Entra no Histórico como `nota.voltar_pendente`. Nota de outro tenant: 404. Na nota lançada, as entradas de material de uso e consumo no estoque são canceladas junto.",
        response: `200
{ "data": { "id": "cl...", "status": "pendente", "discard_reason": null, "discarded_by": null, "discarded_at": null, "launched_as": null, "launch": null }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices/:id/undo-launch",
        auth: "Sessão · emporio:write · Dono e Gerente geral; Financeiro quando não há compra a cancelar; Fiscal e Administrativo só no que lançaram",
        description: "Corrige o lançamento: numa transação só cancela o que a nota `lancada` gerou (a compra com as contas, o estoque e o frete, e as contas da despesa, que vão para o arquivo com o motivo) e devolve a nota para `pendente`. O que já foi cancelado à mão fica como está, e o vínculo do fornecedor fica. Corpo: `reason` (obrigatório) e `refund_total`, o total lido em `undo-preview`: o que foi pago no próprio lançamento é estornado junto. Recusa sem mudar nada: nota que não está lançada (422 `NFE_SITUACAO`), total ausente ou diferente (409 `REFUND_CHANGED`, com o atual em `details.refund_total`), saída já conferida com o banco (409 `PAYMENT_RECONCILED`), pagamento feito depois, pelo A pagar (409 `ENTRY_HAS_PAYMENTS`), gaveta sem caixa aberto (409 `CASH_CLOSED`), encontro de contas (409 `TEM_ENCONTRO`), conta em aprovação (409 `CONTA_EM_APROVACAO`), mês fechado (409 `PERIODO_FECHADO`), conta ligada a máquina usada (409 `ENTRY_IN_MACHINE` ou `ENTRY_IN_SOLD_MACHINE`), máquina da compra vendida (409 `MACHINE_SOLD`). Estoque que fica negativo não recusa, como no cancelar compra. Entra no Histórico da nota como `nota.voltar_pendente`. Nota de outro tenant: 404. Fiscal ou Administrativo em lançamento de outra pessoa ou com pagamento: 403, \"Você só desfaz o lançamento que fez e que ainda não tem pagamento.\" As entradas de material de uso e consumo da nota são canceladas junto.",
        request: `{ "reason": "Centro de custo errado", "refund_total": 100 }`,
        response: `200
{ "data": { "id": "cl...", "status": "pendente", "launched_as": null, "launch": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/received-invoices/:id/undo-preview",
        auth: "Sessão · emporio:read · Dono, Gerente geral e Financeiro; Fiscal e Administrativo só no que lançaram",
        description: "O dinheiro que volta se o lançamento da nota for corrigido agora, no mesmo formato de `purchases/:id/undo-preview`. Nota que não está lançada: 422 `NFE_SITUACAO`. Nota de outro tenant: 404. `material_entries` é quantas entradas de material no estoque a correção vai cancelar.",
        response: `200
{ "data": { "refunds": [], "refund_total": 0, "material_entries": 0 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices/:id/launch",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro, Fiscal e Administrativo (os dois últimos só em parcelas)",
        description: "Lança uma nota `pendente`: numa transação só nascem a compra (itens de mercadoria, de matéria-prima e de bonificação, com estoque e custo; matéria-prima vale como mercadoria; o frete de cada item é o do XML), as contas a pagar da despesa (uma por parcela, \"NF <número>\") e o vínculo de cada item do fornecedor, e a nota passa a `lancada`. Corpo (datas AAAA-MM-DD): `establishment_id` (loja ativa da empresa da nota), `purchased_at`, `received`, `items` (todo item da nota uma vez: `item_number`, `destination` mercadoria, materia_prima, despesa ou bonificacao, `emporio_product_id` e `presentation_id` para mercadoria, matéria-prima e bonificação (e, opcionais, no item de Uso e consumo), e `consumption_class` `tributado`, `st`, `servico` ou `null`, só no item de `despesa`: `tributado` e `st` são Uso e consumo, `servico` é Prestação de serviço, sem classe é Outra despesa; classe em outro destino: 422 em `items`; item com `in_total: false` não é pago: como `despesa` vale zero, e como mercadoria ou matéria-prima é recusado com 422 em `items.<i>.destination`, para ir como `bonificacao`), `cost_center_id` (folha da despesa), `payment` (obrigatório quando há algo a pagar, proibido quando não há: `{ kind: \"a_vista\", paid_from }` ou `{ kind: \"parcelas\", installments: [{ due_date, amount }] }`) e `confirmar_saldo_negativo`. No CT-e e na NFS-e o destino não é escolha (Q583): só `destination: \"despesa\"` sem `consumption_class` (o servidor grava `servico`); outro valor é 422 em `items.<i>.destination` (\"No CT-e o destino é sempre Prestação de serviço de transporte.\" ou \"Na NFS-e o destino é sempre Prestação de serviço.\"). Recusas 422: nota que não está pendente (`NFE_SITUACAO`), loja de outra empresa (`establishment_id`), item sem produto, quantidade que não fecha na unidade ou valores que não fecham (`items`), despesa sem folha (`cost_center_id`), parcelas que não somam o total a pagar (`installments`), fornecedor arquivado (`FORNECEDOR_ARQUIVADO`, sem campo: é preciso desarquivar em Fornecedores). Conta sem saldo: 409 `SALDO_NEGATIVO_CONFIRMAR`. Dois lançamentos ao mesmo tempo: um só passa. Entra no Histórico como `nota.lancar`. Nota de outro tenant: 404. Máquina usada (item único, pela ficha): 422 `MACHINE_QUANTITY` em `items` (quantidade diferente de 1), 409 `MACHINE_OTHER_STORE` em `establishment_id` e 409 `MACHINE_ALREADY_ENTERED` em `items`. Máquina arquivada: 422 em `items`, como qualquer produto arquivado. O centro Estoque de máquinas usadas só recebe lançamento pela ficha da máquina: 409 `COST_CENTER_RESERVED` em `cost_center_id`. Q603: `bonificacao` só vale no item com motivo (CFOP terminado em 910, `in_total: false`, ou sugestão ou valor gravado de bonificação); fora disso, 422 em `items.<i>.destination`, \"O item N não é bonificação: escolha outro destino.\" Fiscal ou Administrativo com `a_vista`: 403 em `payment`, \"Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar.\" Nota com parcela a pagar lançada por quem não mexe no dinheiro avisa o Financeiro por push ou WhatsApp. Item de Uso e consumo com produto (só na NF-e, `destination: \"despesa\"` com `consumption_class` `tributado` ou `st`): o `emporio_product_id` é de um material de uso e consumo, e a quantidade (vezes a `presentation_id`, quando vier) entra no estoque sem custo; as contas não mudam. Com `presentation_id` e sem produto, a embalagem é ignorada. Recusas 422 no campo `items.<i>.emporio_product_id` (`<i>` é a posição no corpo, a partir de 0): `NAO_E_USO_E_CONSUMO` (produto em outra linha de despesa, ou que não é material) e `PRODUTO_DE_USO_E_CONSUMO` (material em item de outro destino). Material arquivado, embalagem arquivada ou que não é dele, ou quantidade quebrada em `unidade`: 422 em `items`. Produto inexistente: 404 `NOT_FOUND` em `items`.",
        request: `{ "establishment_id": "cl...", "purchased_at": "2026-12-14", "received": true, "items": [{ "item_number": 1, "destination": "mercadoria", "emporio_product_id": "cl...", "presentation_id": null }, { "item_number": 2, "destination": "despesa", "consumption_class": "tributado", "emporio_product_id": "cl...", "presentation_id": null }], "cost_center_id": "cl...", "payment": { "kind": "parcelas", "installments": [{ "due_date": "2027-01-14", "amount": 1500.5 }] } }`,
        response: `200
{ "data": { "id": "cl...", "status": "lancada", "launched_as": "compra_e_despesa", "items": [{ "item_number": 1, "in_total": true, "suggestion": null, "chosen": { "destination": "mercadoria", "consumption_class": null, "product": { "id": "cl...", "name": "Etiqueta" }, "presentation": null, "cost_center": null } }], "launch": { "establishment": { "id": "cl...", "name": "Loja Centro" }, "launched_at": "2026-12-14T12:00:00.000Z", "launched_by": { "id": "cl...", "name": "Dono" }, "purchase": { "id": "cl...", "total": 1500.5, "received_at": "2026-12-14T12:00:00.000Z", "canceled_at": null }, "entries": [{ "id": "cl...", "description": "Compra de mercadorias", "amount": 1500.5, "due_date": "2027-01-14T00:00:00.000Z", "status": "pending" }], "can_reopen": false } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/received-invoices/:id/products",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro, Fiscal e Administrativo",
        description: "Cria o produto (e, se vier `presentation`, a embalagem) de dentro de uma nota `pendente`, numa transação só: se a embalagem for recusada, o produto não fica criado. Quem lança a nota cria, sem a chave `cadastrar_produto`; fora da nota, `POST /api/v1/emporio/products` segue exigindo a chave. `kind` (`venda`, `materia_prima` ou `uso_consumo`; padrão `venda`) diz o tipo; `is_supply` continua aceito e só vale sem `kind`. As regras são as do cadastro de produto e de embalagem; a recusa da embalagem vem com o campo prefixado (`presentation.name`, `presentation.base_qty`, `presentation.barcode`). Nota que não está pendente: 422 `NFE_SITUACAO`. Nota de outro tenant: 404. Entra no Histórico como `produto.criar`, `apresentacao.criar` e `nota.criar_produto` (ligada à nota).",
        request: `{ "name": "Ração Premium 15 kg", "category_id": "cl...", "base_unit": "unidade", "content_qty": null, "content_unit": null, "kind": "venda", "presentation": { "name": "Caixa com 4", "base_qty": 4, "barcode": "7891234567895" } }`,
        response: `201
{ "data": { "product": { "id": "cl...", "name": "Ração Premium 15 kg", "base_unit": "unidade" }, "presentation": { "id": "cl...", "name": "Caixa com 4", "base_qty": 4 } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/bank-accounts/:id/statement-lines",
        auth: "Sessão · emporio:read · Dono, Gerente geral e Financeiro",
        description: "As sugestões de par da conciliação (Entrega 5, C47). Query opcional `de` e `ate` (`AAAA-MM-DD`; inválida ou invertida: 422 em `de`/`ate`) e `status` (`aberta`, padrão, `casada`, `ignorada` ou `todas`; outro valor: 422 em `status`). Com `casada`, cada linha traz `match` (`kind` `movimento` ou `cartao`, `id`, `date`, `amount`, `description`, `matched_by`, `matched_at`); com `ignorada`, `ignored` (`reason`, `ignored_by`, `ignored_at`); `todas` traz as três situações, cada linha com o seu `status`. `lines` filtra por `de`/`ate` em todos os status. As sugestões (`candidates`, `strong`) e `unmatched_movements` só existem para as abertas: com `casada` ou `ignorada` vêm vazios. Sem `status`, devolve as linhas ABERTAS do extrato no período, cada uma com os `candidates` do Tibé: movimentos da conta e parcelas de cartão já creditadas, sem carimbo e sem par, com o MESMO valor em centavos e o mesmo sinal (a parcela é entrada pelo líquido) e data a até 3 dias, da mais próxima para a mais distante. `strong` é verdadeiro quando há um candidato só e ele não é candidato de outra linha aberta da conta. `unmatched_movements` traz o que o Tibé tem no período e não é candidato de linha nenhuma. Não escreve nada. Conta de outro tenant: 404 em `bank_account_id`.",
        response: `200
{ "data": { "lines": [{ "id": "cl...", "import_id": "cl...", "fitid": "20261103001", "posted_on": "2026-11-03", "amount": 1500, "trn_type": "CREDIT", "description": "TED RECEBIDA", "status": "aberta", "match": null, "ignored": null, "strong": true, "candidates": [{ "kind": "movimento", "id": "cl...", "date": "2026-11-03", "amount": 1500, "description": "Lançamento direto", "days_apart": 0 }] }], "unmatched_movements": [{ "kind": "cartao", "id": "cl...", "date": "2026-11-05", "amount": 97.5, "description": "Cartão, parcela 1/1" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/bank-accounts/:id/statement-lines/confirm",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Casa linhas do extrato com o que o Tibé já tem (C48). Ou `pairs` (até 500, cada um com `line_id` e UM de `cash_movement_id` ou `card_receivable_id`), ou `fortes: true` (confirma só as sugestões fortes da conta INTEIRA, calculadas no servidor na hora, sem o filtro de período da tela; a tela manda `pairs` com o que mostra); os dois juntos ou nenhum: 422 `pairs`. Cada par precisa valer na hora (linha aberta da conta, alvo da conta sem carimbo nem par, mesmo valor, até 3 dias): o par ruim recusa o LOTE inteiro, 422 `INVALID_PAIR` em `pairs`, com `error.details` `{ index, line_id }`. Linha já casada, ignorada ou alvo já conferido, e a corrida entre dois envios: 409 `PAIR_CONFLICT` em `pairs` (nunca 500). A linha fica `casada`; o movimento ou a parcela ganha carimbo com origem `ofx` (na parcela o carimbo é a conferência: `confirmed_net` igual ao líquido). Nada cria lançamento, baixa ou movimento. Histórico: `conciliacao.casar`, um por par.",
        request: `{ "pairs": [{ "line_id": "cl...", "cash_movement_id": "cl..." }] }`,
        response: `200
{ "data": { "confirmed": 1, "pairs": [{ "line_id": "cl...", "cash_movement_id": "cl...", "card_receivable_id": null }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/bank-accounts/:id/statement-lines/:lineId/undo",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Desfaz o par da linha `casada`: ela volta a `aberta` e o carimbo do movimento ou da parcela só sai se a origem for `ofx` (carimbo manual ou antigo NUNCA é tirado por aqui). Numa linha `ignorada`, volta a `aberta` e limpa o motivo. Linha aberta: 409 `LINE_OPEN`. Linha de outra conta ou inexistente: 404 em `line_id`. Histórico: `conciliacao.desfazer_par` ou `conciliacao.desfazer_ignorada`. Enquanto o par existe, tirar o carimbo do movimento ou da parcela por `finance/statement/reconcile` ou desfazer a conferência da parcela recusa 409 `CASADA_NO_EXTRATO`.",
        response: `200
{ "data": { "id": "cl...", "status": "aberta" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/bank-accounts/:id/statement-lines/:lineId/ignore",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Marca a linha aberta como `ignorada` (uma tarifa que o Tibé não lança, por exemplo). `reason` obrigatório, de 3 a 300 letras (422 `reason`). Só vale para linha aberta: casada ou já ignorada, 409 `LINE_NOT_OPEN`. Volta a aberta com `undo`. Histórico: `conciliacao.ignorar`.",
        request: `{ "reason": "Tarifa que o Tibé não lança" }`,
        response: `200
{ "data": { "id": "cl...", "status": "ignorada", "ignored_reason": "Tarifa que o Tibé não lança" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/bank-accounts/:id/balance-checks",
        auth: "Sessão · emporio:read · Dono, Gerente geral e Financeiro",
        description: "O histórico dos saldos que o banco mostrou (Entrega 5, C50): os informados à mão (`source` `manual`) e os que vieram do OFX (`ofx`, com `import_id`), do mais recente ao mais antigo, até 200. Query opcional `de` e `ate` (`AAAA-MM-DD`; inválida ou invertida: 422 em `de`/`ate`). Cada registro traz `system_balance` (o saldo do Tibé no FIM do dia `balance_on`: movimentos da conta com data até o fim daquele dia mais as parcelas de cartão não canceladas já creditadas na conta até a data, a mesma regra de `saldosDasContas`), `difference` (`bank_balance` menos `system_balance`) e `has_difference` (diferença diferente de zero em centavos). Não escreve nada e nada é ajustado. Conta de outro tenant: 404 em `bank_account_id`.",
        response: `200
{ "data": { "checks": [{ "id": "cl...", "bank_account_id": "cl...", "balance_on": "2026-11-28", "bank_balance": 3820.25, "source": "manual", "notes": "extrato do aplicativo", "import_id": null, "created_by": "Patrícia", "created_at": "2026-12-02T12:00:00.000Z", "system_balance": 3800.25, "difference": 20, "has_difference": true }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/bank-accounts/:id/balance-checks",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Informa o saldo que o banco mostra numa data (Entrega 5, C50). `balance_on` (`AAAA-MM-DD`, até hoje em Brasília: data futura ou que não existe é 422 `balance_on`), `bank_balance` (número com até duas casas, pode ser negativo: 422 `bank_balance`) e `notes` opcional (até 300 letras: 422 `notes`). Grava com `source` `manual`. Mais de um registro na mesma data é permitido: é histórico. Devolve o registro com `system_balance`, `difference` e `has_difference`, como o GET. NADA é ajustado: nenhum movimento, lançamento ou baixa é criado. Histórico: `conciliacao.saldo_informado`. Conta de outro tenant: 404 em `bank_account_id`.",
        request: `{ "balance_on": "2026-11-28", "bank_balance": 3820.25, "notes": "extrato do aplicativo" }`,
        response: `200
{ "data": { "id": "cl...", "bank_account_id": "cl...", "balance_on": "2026-11-28", "bank_balance": 3820.25, "source": "manual", "notes": "extrato do aplicativo", "import_id": null, "created_by": "Patrícia", "created_at": "2026-12-02T12:00:00.000Z", "system_balance": 3800.25, "difference": 20, "has_difference": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/companies",
        auth: "Sessão · emporio:read · Dono, Gerente geral e Financeiro",
        description: "As empresas da conta (Documento Mestre, 30/11/2026), por ordem de criação, com `establishments_count` (lojas) e `bank_accounts_count` (contas bancárias). `document` é o CNPJ sem pontuação, ou nulo. `incluir_arquivados=1` traz as arquivadas. Gestor, Vendedor e Caixa: 403.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Agromax Ltda", "document": "11444777000161", "archived_at": null, "establishments_count": 2, "bank_accounts_count": 3 }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/companies",
        auth: "Sessão · emporio:write · só Dono e Gerente geral (o Financeiro recebe 403)",
        description: "Cria a empresa. `name` obrigatório (422 `name`, até 120 letras). `document` opcional: CNPJ com ou sem máscara (aceita o alfanumérico), gravado sem pontuação; dígito verificador errado: 422 `document`; já usado por outra empresa da conta: 409 `DUPLICATE_DOCUMENT` em `document`; vazio grava nulo. Grava no Histórico (`empresa.criar`).",
        request: `{ "name": "Agromax Ltda", "document": "11.444.777/0001-61" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Agromax Ltda", "document": "11444777000161", "archived_at": null, "establishments_count": 0, "bank_accounts_count": 0 }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/companies/:id",
        auth: "Sessão · emporio:write · só Dono e Gerente geral",
        description: "Edita `name` e `document` (as mesmas regras do cadastro; `document: null` limpa o CNPJ). Empresa de outra conta: 404. Grava no Histórico (`empresa.editar`).",
        request: `{ "name": "Agromax Comércio Ltda" }`,
        response: `200
{ "data": { "id": "cl...", "name": "Agromax Comércio Ltda", "document": "11444777000161", "archived_at": null, "establishments_count": 2, "bank_accounts_count": 3 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/companies/:id/archive",
        auth: "Sessão · emporio:write · só Dono e Gerente geral",
        description: "Arquiva a empresa (sem corpo). Com loja ativa nela: 409 `COMPANY_HAS_ESTABLISHMENTS` (passe as lojas para outra empresa ou arquive-as antes). Empresa de outra conta: 404. Grava no Histórico (`empresa.arquivar`).",
        response: `200
{ "data": { "id": "cl...", "name": "Agromax Ltda", "archived_at": "2026-11-30T12:00:00.000Z", "establishments_count": 0, "bank_accounts_count": 1 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cost-centers",
        auth: "Sessão · emporio:read · todos os papéis do Empório, menos o Caixa (403)",
        description: "A árvore de centros de custo (Documento Mestre, 30/11/2026) em lista plana, em ordem de árvore (cada pai seguido dos filhos, irmãos por `sort_order`). Cada nó traz `code` (fixo para sempre), `code_label` (o código de texto da conta, ex.: `01.01.03`, ou nulo), `type` (`despesa` ou `receita`), `system_key` (nulo nos criados pelo usuário), `children_count`, `entries_count` (lançamentos em qualquer status), `is_leaf` e `classification` (a vigente hoje, ou nula). `incluir_inativos=1` traz os inativos. A conta nova ganha a árvore na primeira leitura.",
        response: `200
{ "data": [{ "id": "cl...", "code": 1, "code_label": null, "name": "Despesas", "description": null, "parent_id": null, "sort_order": 1, "type": "despesa", "system_key": null, "active": true, "children_count": 8, "entries_count": 0, "is_leaf": false, "classification": null }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cost-centers",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Cria um subcentro dentro de `parent_id` (obrigatório: não existe raiz nova). Vai ao fim dos irmãos, herda o `type` do pai e ganha o próximo `code` da conta. Sem nome: 422 `name`. Pai que não existe: 422 `parent_id`. Pai inativo: 409 `PARENT_INACTIVE`. Pai com lançamentos: 409 `HAS_ENTRIES` (a mensagem traz o número). Pai que é nó de sistema (os 12 com `system_key`): 409 `SYSTEM_NODE`. Grava no Histórico (`centro_de_custo.criar`).",
        request: `{ "name": "Aluguel", "description": "Todo mês", "parent_id": "cl..." }`,
        response: `201
{ "data": { "id": "cl...", "code": 15, "code_label": null, "name": "Aluguel", "parent_id": "cl...", "sort_order": 9, "type": "despesa", "active": true, "children_count": 0, "entries_count": 0, "is_leaf": true, "classification": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/cost-centers/:id",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Edita `name`, `description` e `code_label` (texto de até 20 caracteres, sem espaço nas pontas; vazio ou nulo limpa; mais de 20: 422 `code_label`; já usado por outro centro da conta: 409 `CODE_TAKEN` em `code_label`). O `code` nunca muda: se vier no corpo, é descartado. O nome das raízes e dos nós de sistema não se troca: um `name` diferente do atual e do de fábrica dá 409 `SYSTEM_NAME_LOCKED` em `name` (o nome atual passa, para editar só o código e a descrição; o de fábrica passa, para desfazer uma troca antiga). Centro de outra conta: 404. Grava no Histórico (`centro_de_custo.editar`).",
        request: `{ "name": "Aluguel das lojas", "code_label": "06.01" }`,
        response: `200
{ "data": { "id": "cl...", "code": 15, "code_label": "06.01", "name": "Aluguel das lojas" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cost-centers/:id/move",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Move o centro para dentro de `parent_id`, levando os descendentes, e o põe no fim dos irmãos. Para dentro de si mesmo ou de um descendente: 409 `CYCLE`. Para raiz ou pai de outro tipo: 409 `TYPE_MISMATCH`. Pai inativo: 409 `PARENT_INACTIVE`. Pai com lançamentos: 409 `HAS_ENTRIES`. As raízes não se movem (409 `SYSTEM_NODE`). Nó de sistema pode ir para dentro de um grupo do mesmo tipo (e voltar para a raiz), mas não para dentro de outro nó de sistema (409 `SYSTEM_NODE`). Todas em `parent_id`. Grava no Histórico (`centro_de_custo.mover`).",
        request: `{ "parent_id": "cl..." }`,
        response: `200
{ "data": { "id": "cl...", "parent_id": "cl...", "sort_order": 3 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cost-centers/import",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Importa a planilha de centros de custo de despesa. O corpo traz as linhas em texto cru (`linha`, `codigo`, `codigo_pai`, `nivel`, `descricao`, `aceita_despesa`, `comportamento`, `natureza`, `recorrencia`, `efeito_financeiro`; até 1000 linhas, cada coluna até 200 letras) e `dry_run`. Com `dry_run: true` devolve a prévia sem gravar; com `false` grava tudo numa transação ou nada. O servidor traduz o texto (sem acento nem caixa): Comportamento Fixa/Variável/A validar, Natureza Operacional/Financeira/Tributária sobre resultado, Recorrência Recorrente/Não recorrente, Efeito financeiro Com desembolso/Sem desembolso/A validar; vazio e A validar ficam em branco. Código pai vazio põe o centro dentro de Despesas; o pai tem de estar na planilha ou já existir na conta com esse `code_label`. Os códigos 04.01.01, 09.01.04, 09.01.01 e 09.02.05 reposicionam os nós de sistema (frete, taxas de cartão, tarifas bancárias, antecipação) em vez de criar: o nó ganha o código e o lugar, e fica com o nome dele (o nome de nó de sistema não se troca; a prévia avisa quando a Descrição da planilha é outra). Código que já existe vira `existe` e não muda nada (reimportar é inofensivo). Cada linha da prévia traz `acao` (`criar`, `existe`, `mover_sistema` ou `recusa`), `motivo` (nas recusas, com a linha e a coluna) e `avisos` (nível e aceita despesa divergentes, e o nome do nó de sistema que fica, sem recusar). `valid_from` (AAAA-MM-DD, padrão dia 1 do mês em Brasília) é o início da classificação. Com qualquer recusa, `dry_run: false` responde 422 `IMPORT_HAS_ERRORS` em `rows` e não grava nada. Grava no Histórico uma linha (`centro_de_custo.importar`).",
        request: `{ "rows": [{ "linha": 2, "codigo": "01.01", "codigo_pai": "01", "descricao": "Remuneração", "comportamento": "Fixa", "natureza": "Operacional", "recorrencia": "Recorrente", "efeito_financeiro": "Com desembolso" }], "valid_from": "2026-12-01", "dry_run": true }`,
        response: `200
{ "data": { "dry_run": true, "rows": [{ "linha": 2, "codigo": "01.01", "descricao": "Remuneração", "acao": "criar", "avisos": [] }], "totals": { "criar": 1, "existe": 0, "mover_sistema": 0, "recusa": 0 } }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/cost-centers/order",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Regrava a ordem dos subcentros ativos de `parent_id`: `ids` precisa ser exatamente os irmãos ativos de agora, na ordem desejada; senão 409 `ORDER_STALE` em `ids` (\"A ordem mudou em outra tela. Recarregue.\") e nada muda. `operation_key` é obrigatória; repetir o mesmo pedido responde 200 sem regravar. Devolve os filhos de `parent_id` na nova ordem. Grava no Histórico (`centro_de_custo.ordenar`).",
        request: `{ "parent_id": "cl...", "ids": ["cl...", "cl..."], "operation_key": "ord-2026-11-30-1" }`,
        response: `200
{ "data": [{ "id": "cl...", "sort_order": 1 }, { "id": "cl...", "sort_order": 2 }], "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/cost-centers/:id/active",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Ativa ou inativa. Inativar leva os descendentes. Reativar exige o pai ativo (409 `PARENT_INACTIVE`) e reativa só o próprio centro. Raízes e nós de sistema não se inativam: 409 `SYSTEM_NODE`. Grava no Histórico (`centro_de_custo.inativar` ou `.reativar`).",
        request: `{ "active": false }`,
        response: `200
{ "data": { "id": "cl...", "active": false }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/cost-centers/:id/classification",
        auth: "Sessão · emporio:write · Dono, Gerente geral e Financeiro",
        description: "Classifica uma folha de despesa a partir de `valid_from` (AAAA-MM-DD). `behavior`: `fixo` ou `variavel`; `nature`: `operacional`, `financeira` ou `tributaria_resultado` (Tributária sobre resultado); `recurring` e `cash`: booleanos; nulo ou ausente herda do pai. A mesma data de novo atualiza a linha. A view mostra a vigência de hoje. Centro com subcentros: 409 `NOT_A_LEAF`; centro de receita: 409 `TYPE_MISMATCH` (as duas em `cost_center_id`). Grava no Histórico (`centro_de_custo.classificar`).",
        request: `{ "valid_from": "2026-12-01", "behavior": "fixo", "nature": "operacional", "recurring": true, "cash": true }`,
        response: `200
{ "data": { "id": "cl...", "classification": { "valid_from": "2026-12-01", "behavior": "fixo", "nature": "operacional", "recurring": true, "cash": true } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cost-centers/:id/entries",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Financeiro e Gestor da loja (os outros papéis: 403)",
        description: "Os lançamentos do centro, com os cancelados, do vencimento mais novo para o mais antigo, 50 por página. `next_cursor` (nulo na última página) vai em `?cursor=` para pedir a seguinte; cursor que não é de um lançamento deste centro: 422 `cursor`. Cada item traz `description`, a descrição digitada no lançamento manual (nula nos demais). Centro de outra conta: 404.",
        response: `200
{ "data": { "items": [{ "id": "cl...", "entry_type": "expense", "category": "Aluguel", "description": "Aluguel do galpão", "amount": 1200, "status": "pending", "due_date": "2026-12-05T00:00:00.000Z", "paid_at": null, "notes": null, "establishment_id": null, "created_at": "2026-11-30T12:00:00.000Z" }], "next_cursor": "cl..." }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/establishments/:id/pix-account",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Define a conta que recebe o PIX da loja (`bank_account_id`, ou `null` para limpar). Conta inexistente, arquivada ou indisponível para a loja: 422 `bank_account_id`.",
        request: `{ "bank_account_id": "cl..." }`,
        response: `200
{ "data": { "establishment_id": "cl...", "pix_bank_account_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/establishments/:id/pix-accounts",
        auth: "Sessão · emporio:read · quem vende na loja (Vendedor, Caixa, Gestor, Administrativo) e o Financeiro; loja fora do vínculo: 404",
        description: "As contas que a loja pode escolher ao lançar PIX na venda e no fiado: só ativas e disponíveis para a loja, a conta PIX padrão da loja primeiro (`is_store_default`), depois por nome. Sem saldo.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Conta PIX", "bank": "Sicredi", "beneficiary": "Agromax Ltda", "document": "12345678000195", "is_store_default": true }], "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash",
        auth: "Sessão · emporio:read · gaveta de quem tem a loja no vínculo; contas só OWNER e ADMIN · o Administrativo sem contas nem saldos fora do próprio turno",
        description: "Saldos e movimentos. `drawers` traz o saldo da gaveta de cada loja visível, `accounts` o de cada conta (vazio para quem não é Dono, Gerente geral, Financeiro nem Gestor) e `movements` os lançamentos de caixa, do mais recente. Saldo da gaveta = entradas menos saídas; o da conta soma também as parcelas do cartão que já caíram (`effective_on` até hoje em Brasília, pelo `effective_net`). Nada é gravado. Cada gaveta traz `last_count` (a última conferência), `registers` (os caixas numerados: `id`, `number`, `nome`, `saldo`, `turno_aberto`; o `balance` da gaveta é a soma deles, só dinheiro em espécie; desde 16/11/2026 o `turno_aberto` traz `vendas` (`[{ forma, valor }]`, o que as vendas concluídas do turno receberam por forma: Dinheiro, PIX, Cartão, Cheque, Boleto, Fiado) e `vendas_total`) e `manager_balance` (o saldo \"Com a gerência\" da loja, só para o Gestor dela para cima; nulo para os outros). Os movimentos trazem `cash_register_id`, `cash_session_id`, `manager_establishment_id` e `cash_handover_id`, e os da gerência aparecem para o Gestor da loja. `accounts[].to_receive` e `card_receivables` (parcelas futuras do cartão, por data) só vêm para OWNER e ADMIN; `checks` é a carteira de cheques (recebido e depositado) das lojas visíveis. Filtros: `establishment_id`, `bank_account_id` (só OWNER e ADMIN), `company_id` (desde 01/12/2026: só as lojas e as contas da empresa, cruzadas com o alcance do papel; empresa inexistente ou de outro tenant: 404 em `company_id`; loja ou conta fora da empresa: 404), `limit`. Só os movimentos paginam (desde 18/11/2026): `mov_page` (padrão 1; além da última devolve a última) e `mov_per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `mov_per_page`), `mov_order` (`desc`, o mais novo primeiro, é o padrão; `asc` inverte; outro valor: 422 em `mov_order`), e o `data` ganha `movimentos_total` (os movimentos do filtro, antes de paginar), `movimentos_page` (a efetiva) e `movimentos_per_page`. Sem `mov_page` nem `mov_per_page`, o `limit` antigo (padrão 100, máximo 500) continua valendo como corte dos movimentos. Saldos, contas, parcelas e cheques não mudam com a página. Cada movimento traz `scheduled`: verdadeiro quando `occurred_at` é depois de hoje em Brasília (baixa agendada, que ainda não entrou no saldo). Para o Administrativo: `balance`, `last_count` e `manager_balance` de `drawers` vêm `null`; em `registers`, fora do turno que ele abriu, `saldo` é `null`, `vendas` é `[]` e `vendas_total` é `null`; `accounts` e `card_receivables` vêm vazios (`bank_account_id`: 403) e `movements` traz só os do turno que ele abriu e que ainda está aberto (sem turno aberto, vem vazio). Com `establishment_id` (Q697): `accounts` traz só as contas que aparecem na loja (as de todas as lojas e as marcadas para ela), `movements` traz a gaveta e a gerência da loja mais os movimentos das contas marcadas SÓ para ela, e `card_receivables` e `checks` são os da loja. Cada gaveta traz `handover_confirmation_required`, a chave da loja.",
        response: `200
{ "data": { "drawers": [{ "establishment_id": "cl...", "name": "Loja Centro", "balance": 150, "handover_confirmation_required": false }], "accounts": [], "movements": [{ "direction": "entrada", "amount": 50, "origin": "venda" }], "movimentos_total": 48, "movimentos_page": 1, "movimentos_per_page": 20 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/opening",
        auth: "Sessão · emporio:write · caixa e gerência: Gestor da loja para cima; conta: só OWNER e ADMIN",
        description: "Saldo inicial (implantação), uma vez por lugar (409 `OPENING_ALREADY_DONE`): um caixa (`cash_register_id`), a gerência de uma loja (`manager_establishment_id`) OU uma conta (`bank_account_id`). O caixa só recebe saldo inicial enquanto nunca teve turno (depois: 409 `OPENING_ALREADY_DONE`); o troco de um caixa novo entra pelo reforço da gerência na abertura. `establishment_id` sozinho, de antes dos caixas numerados, vale como o Caixa 1 da loja. Informar mais de um lugar ou nenhum: 422 `cash_register_id`. `amount` maior que zero (422 `amount`). `occurred_at` opcional (padrão agora); data depois de hoje: 422 `occurred_at`, \"A data não pode ser futura.\".",
        request: `{ "cash_register_id": "cl...", "amount": 200 }`,
        response: `201
{ "data": { "direction": "entrada", "amount": 200, "origin": "implantacao" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/card-acquirers",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Gestor e Financeiro (os outros: 403 `FORBIDDEN`)",
        description: "Adquirentes (maquininhas) da conta, com `rates_count` (linhas de taxa) e a configuração: `business_day_rule` (`proximo_dia_util` ou `dias_corridos`), `refunds_mdr_on_cancel` (o cancelamento devolve a taxa), `auto_anticipation_enabled`, `auto_anticipation_pct_month`, `auto_anticipation_business_days` e `auto_anticipation_since` (AAAA-MM-DD). Traz também a conta de recebimento (Q687): `bank_account_id`, `bank_account_name`, `company_id` e `company_name` (os quatro nulos na maquininha sem conta; `bank_account_name` também vem nulo para quem não vê conta). É a conta sugerida ao criar uma forma de pagamento: a que vale em cada venda é a da forma. Filtro: `incluir_arquivadas=1`.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Stone", "archived_at": null, "rates_count": 4, "business_day_rule": "proximo_dia_util", "refunds_mdr_on_cancel": true, "auto_anticipation_enabled": false, "auto_anticipation_pct_month": null, "auto_anticipation_business_days": 1, "auto_anticipation_since": null, "bank_account_id": "cl...", "bank_account_name": "Conta Corrente", "company_id": "cl...", "company_name": "Empresa Exemplo" }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/card-acquirers",
        auth: "Sessão · emporio:write · só OWNER e gerente geral",
        description: "Cadastra a adquirente. Nome repetido, sem diferenciar caixa: 409 `VALIDATION_ERROR` no campo `name`. Aceita a configuração (todos opcionais): `business_day_rule` (422 no campo se desconhecida), `refunds_mdr_on_cancel`, `auto_anticipation_enabled`, `auto_anticipation_pct_month` (0 a 20), `auto_anticipation_business_days` (inteiro de 0 a 30, padrão 1) e `auto_anticipation_since` (AAAA-MM-DD). Ligar a automática sem percentual ou sem data inicial: 422 `VALIDATION_ERROR` no campo de cada um. `bank_account_id` (opcional, texto ou `null`) é a conta de recebimento, e a resposta traz os quatro campos do GET. Recusas em `bank_account_id`: conta inexistente ou de outro tenant, 404 `NOT_FOUND`; conta arquivada, 422 `VALIDATION_ERROR`, \"Esta conta está arquivada.\"; valor que não é texto, 422 \"Escolha a conta de recebimento.\"",
        request: `{ "name": "Stone", "business_day_rule": "proximo_dia_util", "auto_anticipation_enabled": true, "auto_anticipation_pct_month": 2.5, "auto_anticipation_since": "2026-11-10", "bank_account_id": "cl..." }`,
        response: `201
{ "data": { "id": "cl...", "name": "Stone", "archived_at": null, "rates_count": 0, "business_day_rule": "proximo_dia_util", "refunds_mdr_on_cancel": true, "auto_anticipation_enabled": true, "auto_anticipation_pct_month": 2.5, "auto_anticipation_business_days": 1, "auto_anticipation_since": "2026-11-10", "bank_account_id": "cl...", "bank_account_name": "Conta Corrente", "company_id": "cl...", "company_name": "Empresa Exemplo" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/card-acquirers/:id",
        auth: "Sessão · emporio:write · só OWNER e gerente geral",
        description: "Renomeia (`name`), muda a configuração (os seis campos do POST; a validação vale sobre o estado final, então tirar o percentual com a automática ligada é 422 no campo) e arquiva ou reativa (`archived`), tudo numa transação só: se o arquivamento é recusado, nada muda. Arquivar com forma de pagamento ligada na maquininha: 409 `VALIDATION_ERROR` (desligue ou troque a maquininha da forma antes). A taxa antiga vigente não impede o arquivamento. Mudar a configuração vale só para vendas futuras. `bank_account_id` muda a conta de recebimento: ausente não muda, `null` ou vazio deixa a maquininha sem conta (aceito mesmo com formas ligadas). Recusas em `bank_account_id`: 404 `NOT_FOUND`; 422 `VALIDATION_ERROR`, \"Esta conta está arquivada.\" (mesmo reenviando a conta que ela já tem); 422 \"Escolha a conta de recebimento.\" para valor que não é texto; 409 `EMPRESAS_DIFERENTES` quando a conta nova é de outra empresa que a conta de uma forma ligada nesta maquininha: \"Estas formas usam conta de outra empresa: {nomes}. Para mudar de empresa, deixe esta maquininha sem conta, troque a conta das formas e depois escolha a conta aqui.\" A troca da conta entra no Histórico como `cartao.adquirente.editar` e não muda venda nem parcela.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "name": "Stone", "archived_at": "2026-11-09T12:00:00.000Z", "rates_count": 4, "business_day_rule": "proximo_dia_util", "refunds_mdr_on_cancel": true, "auto_anticipation_enabled": false, "auto_anticipation_pct_month": null, "auto_anticipation_business_days": 1, "auto_anticipation_since": null, "bank_account_id": null, "bank_account_name": null, "company_id": null, "company_name": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/payment-methods",
        auth: "Sessão · emporio:read · só OWNER, gerente geral e financeiro",
        description: "Formas de pagamento configuráveis do Vender (cartão de débito, cartão de crédito ou outro), as arquivadas no fim. Na primeira leitura de uma conta a API cria, desligadas e sem conta, as formas iniciais Cielo, Stone, Mercado Pago e Mercado Livre (a Stone e as demais não nascem onde já existe forma de nome parecido ou adquirente de mesmo nome com taxa vigente). `fees` traz a taxa por número de parcelas (1 é à vista) e `in_use` diz se algum pagamento aponta para a forma.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Stone", "kind": "credito", "acquirer_id": "cl...", "acquirer_name": "Stone", "bank_account_id": "cl...", "bank_account_name": "Conta PIX", "days": 30, "installments_enabled": true, "all_establishments": true, "establishment_ids": [], "enabled": true, "archived_at": null, "fees": [{ "installments": 1, "fee_pct": 2.5, "fee_fixed": 0 }, { "installments": 2, "fee_pct": 3.5, "fee_fixed": 0 }], "in_use": false }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payment-methods",
        auth: "Sessão · emporio:write · só OWNER, gerente geral e financeiro",
        description: "Cadastra a forma. `kind`: `debito`, `credito` ou `outro`. `days` de 0 a 365. Ligar exige `bank_account_id` (422 no campo). Sem `acquirer_id`, ao ligar, a API usa a adquirente ativa de mesmo nome ou cria uma com os padrões de hoje, já com a conta da forma. Maquininha (escolhida, mantida ou achada pelo nome) com conta de recebimento de outra empresa que a conta da forma: 409 `EMPRESAS_DIFERENTES` em `acquirer_id`, \"A maquininha {nome} recebe em outra empresa. Escolha uma conta da mesma empresa ou outra maquininha. Para mudar a maquininha de empresa, tire antes a conta dela.\", e nada é gravado; maquininha sem conta não recusa. `all_establishments` falso exige `establishment_ids` (422 no campo), e loja de outra empresa que a conta recusa com 409 `EMPRESAS_DIFERENTES` em `establishment_ids`. `fees`: parcelas de 1 a 12 sem repetir, taxa de 0 a 100, `fee_fixed` opcional (não negativa); a linha 1x é obrigatória, o débito só tem 1x, e o parcelado ligado exige ao menos uma linha de 2x a 12x (422 em `fees`). Nome repetido, mesmo arquivada: 409 no campo `name`.",
        request: `{ "name": "Stone", "kind": "credito", "bank_account_id": "cl...", "days": 30, "installments_enabled": true, "all_establishments": true, "establishment_ids": [], "enabled": true, "fees": [{ "installments": 1, "fee_pct": 2.5 }, { "installments": 2, "fee_pct": 3.5 }] }`,
        response: `201
{ "data": { "id": "cl...", "name": "Stone", "kind": "credito", "enabled": true, "in_use": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/payment-methods/:id",
        auth: "Sessão · emporio:write · só OWNER, gerente geral e financeiro",
        description: "Edita a forma inteira (o mesmo corpo do POST, com as mesmas recusas, inclusive 409 `EMPRESAS_DIFERENTES` em `acquirer_id`); as linhas de taxa trocam todas de uma vez. A taxa nova vale para as vendas novas: a venda antiga guarda a taxa no pagamento. Mudar o tipo de uma forma com venda: 409 no campo `kind`.",
        request: `{ "name": "Stone", "kind": "credito", "bank_account_id": "cl...", "days": 30, "installments_enabled": true, "all_establishments": true, "establishment_ids": [], "enabled": true, "fees": [{ "installments": 1, "fee_pct": 2.5 }, { "installments": 2, "fee_pct": 3.9 }] }`,
        response: `200
{ "data": { "id": "cl...", "name": "Stone", "kind": "credito", "enabled": true, "in_use": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payment-methods/:id/archive",
        auth: "Sessão · emporio:write · só OWNER, gerente geral e financeiro",
        description: "Arquiva a forma: ela sai do Vender e guarda o nome (o nome continua ocupado). Repetir devolve a forma como está.",
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-12-08T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payment-methods/:id/unarchive",
        auth: "Sessão · emporio:write · só OWNER, gerente geral e financeiro",
        description: "Reativa a forma. Sem conta de destino, ela volta desligada. Se a maquininha da forma hoje tem conta de recebimento de outra empresa que a conta da forma: 409 `EMPRESAS_DIFERENTES`, sem `field`, e a forma continua arquivada.",
        response: `200
{ "data": { "id": "cl...", "archived_at": null, "enabled": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/card-anticipations",
        auth: "Sessão · emporio:read · gestor da loja, financeiro, gerente geral e OWNER (o gestor vê as lojas dele)",
        description: "Antecipações de recebíveis do cartão, da mais recente para a mais antiga (empate de dia pelo `id`). Filtros: `de` e `ate` (AAAA-MM-DD, sobre `operated_on`), `establishment_id` (os valores da operação saem só das parcelas dessa loja) e o cursor `before` (AAAA-MM-DD) mais `before_id`, o `operated_on` e o `id` da última da página anterior, sempre os dois juntos. Se vier só `before`, 422 no campo `before_id`; se vier só `before_id`, 422 no campo `before`. Paginação (desde 18/11/2026): `page` (padrão 1; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`; outro valor: 422 em `order`). O cursor `before` segue valendo (sempre decrescente) e, sem `page`, mantém o corte antigo em 200. O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. `effective_pct_month` é o custo sobre o previsto, ao mês, pela média dos dias antecipados ponderada pelo líquido (nulo sem parcelas vivas). `can_undo` é verdadeiro na pontual não desfeita e sem parcela conciliada.",
        response: `200
{ "data": [{ "id": "cl...", "kind": "pontual", "acquirer_name": "Stone", "bank_account_id": "cl...", "bank_account_name": "Conta PIX", "operated_on": "2026-11-09", "gross_amount": 309, "expected_net": 300, "received_net": 291, "fee_amount": 9, "effective_pct_month": 3.5, "receivables_count": 3, "undone_at": null, "can_undo": true }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/card-anticipations",
        auth: "Sessão · emporio:write · gestor da loja de cada parcela, financeiro, gerente geral e OWNER",
        description: "Antecipa parcelas de cartão (pontual): `receivable_ids` (futuras, não canceladas, não antecipadas, não conciliadas e da mesma conta bancária), `operated_on` (AAAA-MM-DD, não no futuro) e `received_net`, o líquido que a adquirente pagou (maior que zero e no máximo a soma dos líquidos efetivos). O custo (soma menos recebido) é rateado pelas parcelas na proporção do líquido, as parcelas passam a valer em `operated_on` com o líquido menos a parte, e nasce uma despesa paga \"Antecipação de recebíveis\" por loja. Lista vazia, parcela cancelada, já antecipada, que já caiu ou de contas diferentes: 422 `VALIDATION_ERROR` em `receivable_ids`; parcela inexistente ou de loja que o ator não vê: 404; `received_net` fora do limite: 422 em `received_net`; `operated_on` futuro: 422 em `operated_on`.",
        request: `{ "receivable_ids": ["cl...", "cl...", "cl..."], "operated_on": "2026-11-09", "received_net": 291, "notes": "Antecipação de novembro" }`,
        response: `201
{ "data": { "id": "cl...", "kind": "pontual", "acquirer_name": "Stone", "bank_account_id": "cl...", "bank_account_name": "Conta PIX", "operated_on": "2026-11-09", "gross_amount": 309, "expected_net": 300, "received_net": 291, "fee_amount": 9, "effective_pct_month": 3.5, "receivables_count": 3, "undone_at": null, "can_undo": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/sales/:id/card-receipt",
        auth: "Sessão · emporio:write · gestor da loja da venda, financeiro, gerente geral e OWNER",
        description: "Recebe, de uma vez, as parcelas de cartão abertas de uma venda (não canceladas, não conferidas e não antecipadas), pagas com a taxa da antecipação que a adquirente cobrou. `received_on` (AAAA-MM-DD, não no futuro e não antes do dia da venda) e `fee_amount` (zero ou mais e menor que a soma dos líquidos das parcelas); `notes` é opcional. A parcela que já caiu fica no dia dela, as futuras passam para `received_on`, todas ficam conferidas, e nasce uma despesa paga \"Antecipação de recebíveis\" (descrição \"Taxa de antecipação\") com a taxa; com taxa zero não nasce despesa. O resultado é uma operação que se desfaz em `card-anticipations/:id/undo`. Venda inexistente ou de loja que o ator não vê: 404; sem parcela aberta: 409 `SEM_PARCELA`; taxa inválida ou que não cabe no líquido: 422 em `fee_amount`; data inválida, futura ou anterior à venda, ou parcelas em contas diferentes: 422 em `received_on`; mês fechado: 409 `PERIODO_FECHADO` em `received_on`.",
        request: `{ "received_on": "2026-12-08", "fee_amount": 10, "notes": "Antecipação combinada com a Stone" }`,
        response: `201
{ "data": { "id": "cl...", "kind": "pontual", "acquirer_name": "Stone", "bank_account_id": "cl...", "bank_account_name": "Conta PIX", "operated_on": "2026-12-08", "gross_amount": 309, "expected_net": 300, "received_net": 290, "fee_amount": 10, "effective_pct_month": 1.8, "receivables_count": 3, "undone_at": null, "can_undo": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/card-anticipations/:id/undo",
        auth: "Sessão · emporio:write · gestor da loja de cada parcela, financeiro, gerente geral e OWNER",
        description: "Desfaz uma antecipação pontual: as parcelas voltam ao previsto (`effective_on` e `effective_net` iguais a `expected_on` e `net_amount`, sem custo) e a despesa de antecipação é cancelada. Já desfeita: 409 `ANTECIPACAO_DESFEITA`; com parcela carimbada na conciliação: 409 `ANTECIPACAO_CONCILIADA`; com parcela de venda cancelada: 409 `ANTECIPACAO_VENDA_CANCELADA` (o estorno já saiu pelo efetivo e o custo fica; `can_undo` vem falso); a automática se desfaz cancelando a venda (422 `VALIDATION_ERROR`).",
        response: `200
{ "data": { "id": "cl...", "kind": "pontual", "fee_amount": 9, "receivables_count": 0, "undone_at": "2026-11-09T15:00:00.000Z", "can_undo": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/card-fee-rates",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Financeiro e Gestor, este só nas lojas do vínculo (os outros: 403 `FORBIDDEN`; o nome da conta só para quem gere a loja)",
        description: "Tabela de taxas de cartão: uma linha por loja, adquirente, bandeira (`visa_master`, `elo`, `hipercard`, `amex`, `outra` ou `qualquer`), modalidade (`debito`, `credito_vista`, `credito_parcelado`), faixa de parcelas e vigência. `in_use` diz que alguma venda copiou a linha. Filtros: `establishment_id`, `acquirer_id`, `vigentes_em` (AAAA-MM-DD), `incluir_encerradas=1`. Sem filtro de data, vêm as vigentes e as futuras.",
        response: `200
{ "data": [{ "id": "cl...", "establishment_id": "cl...", "acquirer_id": "cl...", "acquirer_name": "Stone", "brand": "visa_master", "kind": "credito_parcelado", "installments_from": 2, "installments_to": 6, "fee_pct": 3.5, "fee_fixed": 0, "days": 30, "bank_account_id": "cl...", "bank_account_name": "Conta PIX", "valid_from": "2026-01-01", "valid_to": null, "in_use": false, "updated_by_name": "Ana" }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/card-fee-rates",
        auth: "Sessão · emporio:write · gestor da loja, gerente geral e OWNER",
        description: "Cria uma linha. Faixa 1 a 1 no débito e no crédito à vista, 2 a 12 no parcelado (422 `installments_from`/`installments_to`). `fee_pct` de 0 a 100, `fee_fixed` em reais por transação (padrão 0), `days` de 0 a 120, conta ativa e adquirente ativa. Linha que cruza outra da mesma loja, adquirente, bandeira, modalidade, parcelas e período: 409 `VALIDATION_ERROR` em `valid_from`.",
        request: `{ "establishment_id": "cl...", "acquirer_id": "cl...", "brand": "visa_master", "kind": "credito_parcelado", "installments_from": 2, "installments_to": 6, "fee_pct": 3.5, "days": 30, "bank_account_id": "cl...", "valid_from": "2026-12-01" }`,
        response: `201
{ "data": { "id": "cl...", "brand": "visa_master", "fee_pct": 3.5, "valid_from": "2026-12-01", "valid_to": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/card-fee-rates/:id",
        auth: "Sessão · emporio:write · gestor da loja, gerente geral e OWNER",
        description: "Edita no lugar uma linha que nenhuma venda usou. Em uso: 409 `RATE_IN_USE` (use `/renew`). Aceita os campos do POST, menos loja e adquirente.",
        request: `{ "fee_pct": 3.7 }`,
        response: `200
{ "data": { "id": "cl...", "fee_pct": 3.7 }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/card-fee-rates/:id",
        auth: "Sessão · emporio:write · gestor da loja, gerente geral e OWNER",
        description: "Remove a linha que nenhuma venda usou. Em uso: 409 `RATE_IN_USE`, a menos que venha `?encerrar=1`, que a mantém e a faz valer até ontem.",
        response: `200
{ "data": { "id": "cl...", "encerrada": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/card-fee-rates/:id/renew",
        auth: "Sessão · emporio:write · gestor da loja, gerente geral e OWNER",
        description: "Nova vigência: a linha atual passa a valer até a véspera de `valid_from` e nasce outra, copiando o resto e mudando só o que vier (`fee_pct`, `fee_fixed`, `days`, `bank_account_id`, faixa). `valid_from` tem de ser depois do começo da linha (422 `valid_from`); linha já encerrada: 422.",
        request: `{ "valid_from": "2026-12-01", "fee_pct": 3.8 }`,
        response: `201
{ "data": { "id": "cl...", "fee_pct": 3.8, "valid_from": "2026-12-01", "valid_to": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/checks",
        auth: "Sessão · emporio:read · quem tem a loja no vínculo",
        description: "Cheques recebidos nas vendas, por `good_for` (bom para; o sem data vem primeiro), cada um com `holder_name` (em nome de quem é). Desde a Entrega 3 (C22 a C24) cada cheque traz também `agency`, `account`, `holder_document` (CPF ou CNPJ do emitente, só dígitos) e `notes`. Os obrigatórios são banco, agência, conta, número, nome do emitente, CPF/CNPJ, valor e `good_for`: qualquer um faltando (`null`) deixa o cheque \"A completar\", e `incomplete` é `true` no `recebido` e no `reapresentado` nessa situação. Filtros: `establishment_id`, `customer_id` (antes `contact_id`), `status` (`recebido`, `depositado`, `compensado`, `devolvido`, `devolvido_ao_cliente`). A carteira é a soma dos `recebido` e `depositado` (também vem em `GET /api/v1/emporio/cash`).",
        response: `200
{ "data": [{ "id": "cl...", "number": "000123", "bank": "Sicredi", "good_for": "2026-12-10", "incomplete": false, "amount": 100, "status": "recebido", "customer_id": "cl...", "customer_name": "Seu Zé" }], "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/checks/:id",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro e o Gestor da loja do cheque",
        description: "Completa ou corrige um cheque (frente C, Q354, Q355). Corpo com `number` (até 30), `bank` (até 60), `agency` (até 10), `account` (até 20), `good_for` (AAAA-MM-DD), `holder_name` (até 120), `holder_document` (CPF ou CNPJ do emitente, com ou sem máscara; grava só os dígitos; dígito verificador errado ou tamanho diferente de 11 e 14: 422 `holder_document`) e `notes` (observação, opcional, até 500, pode ser esvaziada), todos opcionais, ao menos um (senão 422 `number`, \"Informe ao menos um dado do cheque.\"). Pode deixar vazio o que ainda falta (completar aos poucos); apagar o que já está preenchido ou esvaziar o nome: 422 no campo, \"Não dá para apagar: troque por outro valor.\" Só em cheque `recebido` ou `reapresentado`: os outros recebem 409 `CHEQUE_FORA_DA_CARTEIRA`. Sem permissão (Vendedor, Caixa, Gestor de outra loja): 403; cheque inexistente ou de outra conta: 404. Vai para o Histórico (`cheque.completar`) com o antes e o depois. Devolve o cheque com `incomplete`.",
        request: `{ "number": "000123", "bank": "Sicredi", "good_for": "2026-12-10" }`,
        response: `200
{ "data": { "id": "cl...", "number": "000123", "bank": "Sicredi", "good_for": "2026-12-10", "incomplete": false, "status": "recebido" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/checks/:id/deposit",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR com a loja no vínculo · o Administrativo só com a chave Depositar cheque",
        description: "Depositar: `recebido` (ou `reapresentado`, depois da devolução temporária) para `depositado`, na conta escolhida (422 `bank_account_id`). Fora da ordem: 409 `CHECK_STATUS`. Cheque \"A completar\": 409 `CHEQUE_INCOMPLETO` com `field` no primeiro obrigatório que falta, na ordem `bank`, `agency`, `account`, `number`, `holder_name`, `holder_document`, `amount`, `good_for` (\"Complete o banco do cheque antes de depositar.\"). `deposited_on` (AAAA-MM-DD, opcional, padrão hoje) é o dia do depósito, de hoje menos 31 a hoje mais 31 (fora: 422 `deposited_on` com a janela); só Financeiro, Gerente geral e Dono mudam a data (outros: 403 `deposited_on`, \"Só o Financeiro, o Gerente geral e o Dono mudam a data.\").",
        request: `{ "bank_account_id": "cl...", "deposited_on": "2026-11-18" }`,
        response: `200
{ "data": { "id": "cl...", "status": "depositado", "bank_account_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/checks/:id/clear",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Compensou: `depositado` para `compensado`, e o valor entra na conta do depósito (movimento `cheque_compensado`). Corpo opcional: `cleared_on` (AAAA-MM-DD, padrão hoje) é o dia em que compensou, de hoje menos 31 a hoje mais 31 (fora: 422 `cleared_on` com a janela); só Financeiro, Gerente geral e Dono mudam a data (outros: 403 `cleared_on`). Fora da ordem: 409 `CHECK_STATUS`.",
        request: `{ "cleared_on": "2026-11-17" }`,
        response: `200
{ "data": { "id": "cl...", "status": "compensado" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/checks/:id/return",
        auth: "Sessão · emporio:write · só OWNER e ADMIN",
        description: "Voltou: `recebido`, `reapresentado` ou `depositado` para `devolvido`. `reason` obrigatório (422 `reason`). O pagamento do cheque sai do lançamento da venda, que volta a pendente, e o cliente volta a dever no fiado (uma vez só, mesmo depois de uma devolução temporária). Fora da ordem: 409 `CHECK_STATUS`.",
        request: `{ "reason": "Sem fundos" }`,
        response: `200
{ "data": { "id": "cl...", "status": "devolvido", "return_reason": "Sem fundos" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/checks/:id/temporary-return",
        auth: "Sessão · emporio:write · gestor da loja ou Financeiro (permissão `dinheiro`)",
        description: "Devolução temporária (RF-FIN-025, 026): o banco devolveu o cheque `depositado`, que será reapresentado. Vira `reapresentado`, sai da conta do depósito (`deposited_at` e `bank_account_id` voltam a nulo), ganha a nova previsão `good_for` (obrigatória, AAAA-MM-DD, não pode ser antes de hoje no horário de Brasília: 422 `good_for`) e conta a reapresentação. `reason` obrigatório (422 `reason`). A dívida do cliente continua quitada e nenhum dinheiro se move. O cheque reapresentado deposita de novo (`checks/:id/deposit`), compensa uma vez só, ou volta de vez (`checks/:id/return`). Só vale para cheque `depositado`; qualquer outro estado, inclusive o compensado: 409 `CHECK_STATUS`.",
        request: `{ "reason": "Sem fundos, reapresentar", "good_for": "2026-12-20" }`,
        response: `200
{ "data": { "id": "cl...", "status": "reapresentado", "good_for": "2026-12-20", "bank_account_id": null, "deposited_at": null }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/checks/:id/supplier-return",
        auth: "Sessão · emporio:write · gestor da loja ou Financeiro (permissão `dinheiro`)",
        description: "Devolução do cheque repassado (RF-FIN-028, C27): o fornecedor devolveu o cheque `repassado`. Numa transação só: a baixa da despesa é estornada sem dinheiro (a conta do fornecedor volta a aberta), a dívida do cliente volta (como em `checks/:id/return`) e o cheque vai a `devolvido`, com `returned_at` e `return_reason`; `supplier_id`, `passed_at` e `passed_payment_id` ficam, para a auditoria. Nenhum movimento de caixa nasce. `reason` obrigatório (422 `reason`). Só vale para cheque `repassado`; qualquer outro estado, inclusive a segunda chamada: 409 `CHECK_STATUS`. `operation_key` é aceita e ignorada: as chaves dos estornos saem do cheque e da baixa.",
        request: `{ "reason": "Fornecedor devolveu: sem fundos" }`,
        response: `200
{ "data": { "id": "cl...", "status": "devolvido", "supplier_id": "cl...", "passed_at": "2026-12-01T12:00:00.000Z", "return_reason": "Fornecedor devolveu: sem fundos" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/boletos",
        auth: "Sessão · emporio:read · quem tem a loja no vínculo",
        description: "Boletos registrados nas vendas, do vencimento mais antigo ao mais novo; os cancelados (venda cancelada) não aparecem. Filtros: `status` (`aberto`, que inclui os vencidos, `vencido`, `pago` ou `no_fiado`; outro valor: 422 `status`), `loja` (ou `establishment_id`; loja fora do vínculo: 404) e `customer_id`. `overdue` é verdadeiro no boleto `aberto` com `due_on` antes de hoje em Brasília (calculado, não gravado). `due_on` e `paid_on` são datas de calendário.",
        response: `200
{ "data": [{ "id": "cl...", "sale_id": "cl...", "sale_number": 12, "customer_id": "cl...", "customer_name": "Seu Zé", "establishment_id": "cl...", "establishment_name": "Loja Centro", "number": "0001", "due_on": "2026-12-10", "amount": 100, "status": "aberto", "overdue": false, "bank_account_id": null, "bank_account_name": null, "paid_on": null, "paid_amount": null, "difference": null, "sent_to_fiado_at": null, "reason": null }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/boletos/:id/pay",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro e Gestor da loja",
        description: "Boleto pago: `aberto` para `pago`, e o valor entra na conta escolhida (movimento `boleto_pago`, na data `paid_on`, de hoje menos 31 a hoje mais 31 dias: fora, 422 `paid_on` com \"A data precisa estar entre DD/MM/AAAA e DD/MM/AAAA.\"; padrão hoje; data futura vira Agendado no extrato e só conta no saldo no dia). Mudam a data o Financeiro, o Gerente geral, o Dono e o Gestor da loja do boleto (os demais: 403 `paid_on`, \"Só o Financeiro, o Gerente geral e o Dono mudam a data.\"); o Gestor da loja escolhe só dia passado: data futura (agendar) é do Financeiro, do Gerente geral e do Dono, e para o Gestor é 403 `paid_on`, \"Só o Financeiro, o Gerente geral e o Dono agendam uma data futura.\". `bank_account_id` obrigatório e de conta ativa (422 `bank_account_id`). `paid_amount` (opcional, maior que zero: 422 `paid_amount`) é o valor que o banco recebeu: o movimento da conta e o `paid_amount` do boleto levam esse valor, o boleto guarda o original em `amount`, e `difference` (pago menos original) vira \"Juros recebidos\" (positivo) ou \"Desconto concedido\" (negativo) no Resultado da loja do boleto, no mês de `paid_on`; sem ele vale o valor do boleto. Fora da ordem: 409 `BOLETO_STATUS`.",
        request: `{ "bank_account_id": "cl...", "paid_on": "2026-12-10", "paid_amount": 100.1 }`,
        response: `200
{ "data": { "id": "cl...", "status": "pago", "bank_account_id": "cl...", "paid_on": "2026-12-10", "amount": 99.9, "paid_amount": 100.1, "difference": 0.2 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/boletos/:id/to-fiado",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Financeiro e Gestor da loja",
        description: "Mandar para o fiado: `aberto` para `no_fiado`. `reason` obrigatório (422 `reason`). O pagamento do boleto sai do lançamento da venda, que volta a pendente, e o cliente volta a dever no fiado; com a venda já absorvida por acordo, o valor vira parcela extra do acordo, vencendo hoje. Fora da ordem: 409 `BOLETO_STATUS`.",
        request: `{ "reason": "Cliente não pagou" }`,
        response: `200
{ "data": { "id": "cl...", "status": "no_fiado", "reason": "Cliente não pagou" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/transfers",
        auth: "Sessão · emporio:write · sai da gerência: Gestor daquela loja para cima; sai de conta: só OWNER e ADMIN",
        description: "Transfere dinheiro entre contas e a gerência das lojas (entrega 2: a gaveta não transfere mais). `from` e `to` levam `bank_account_id` (conta) OU `manager_establishment_id` (\"Com a gerência\" de uma loja; extensão aditiva). `establishment_id` (a gaveta) na origem ou no destino: 422 `DRAWER_TRANSFER` em `from` ou `to` (\"A gaveta vai ao gerente pela sangria ou pelo malote.\"). Origem igual ao destino: 422 `to`. Saldo de origem menor que o valor: 409 `INSUFFICIENT_CASH` em `amount`. Grava dois movimentos `transferencia` e nada no Financeiro. `operation_key` obrigatória: repetir devolve a transferência gravada com 200. Na resposta, `from.establishment_id` só vem preenchido nas transferências da gaveta de antes da entrega 2. Desde a Entrega 2a (Q402), saindo de CONTA bancária sem saldo a primeira chamada recusa com 409 `SALDO_NEGATIVO_CONFIRMAR` em `amount` (`error.details` traz `saldo_atual` e `saldo_resultante`), e reenviar com `confirmar_saldo_negativo: true` transfere e deixa a conta negativa; sair da gerência sem saldo segue `INSUFFICIENT_CASH`. Entrega 4a (extensão aditiva): `fee_amount` opcional (tarifa bancária, só com origem em conta: outra origem, 422 `fee_amount`) vira uma despesa paga pela conta de origem, no nó \"Tarifas bancárias\", com Histórico, ligada por `fee_entry_id`; a checagem de saldo negativo olha valor mais tarifa. A loja da despesa vem de `fee_establishment_id` (da mesma empresa da conta: 409 `EMPRESAS_DIFERENTES` em `fee_establishment_id`); sem ela vale a única loja ativa da empresa, e com mais de uma 422 `fee_establishment_id`. `receipt_ref` opcional: número do comprovante, até 60 caracteres (422 `receipt_ref`). A resposta traz `fee_amount`, `fee_entry_id`, `receipt_ref`, `reversed_at`, `reversed_reason` e `reversed_by_user_id`.",
        request: `{ "operation_key": "k-20", "from": { "manager_establishment_id": "cl..." }, "to": { "bank_account_id": "cl..." }, "amount": 150 }`,
        response: `201
{ "data": { "id": "cl...", "amount": 150, "from": { "establishment_id": null, "bank_account_id": null, "manager_establishment_id": "cl..." }, "to": { "establishment_id": null, "bank_account_id": "cl...", "manager_establishment_id": null }, "fee_amount": null, "fee_entry_id": null, "receipt_ref": null, "reversed_at": null, "reversed_reason": null, "reversed_by_user_id": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/transfers",
        auth: "Sessão · emporio:read · Gestor da loja, Financeiro, Gerente geral e Dono; cada linha só aparece para quem enxerga a origem (a loja da gerência, ou as contas: Dono e Gerente geral)",
        description: "As transferências do período, da mais recente para a mais antiga. Mais de 500 transferências visíveis no período: 422 `ate` (reduza o intervalo). Query: `de` e `ate` (AAAA-MM-DD, obrigatórios, até 92 dias; 422 no campo que falhar) e `company_id` opcional (empresa que não existe: 404 em `company_id`). Cada item traz o formato da resposta do POST (sem `replayed`) mais `occurred_on` (o dia da criação em Brasília), `from_name`, `to_name`, `created_by_user_id`, `created_by_name` e `reversed` (verdadeiro quando estornada, com `reversed_at`, `reversed_reason` e `reversed_by_user_id`). Alimenta o botão de estornar. `establishment_id` opcional (Q697): só as transferências com uma ponta na gaveta ou na gerência da loja, ou numa conta que aparece nela (a arquivada inclusa). Loja inexistente, fora do alcance ou de outra empresa: 404 \"Loja não encontrada.\" em `establishment_id`.",
        response: `200
{ "data": [{ "id": "cl...", "occurred_on": "2026-12-01", "from_name": "Conta principal", "to_name": "Gerência da Loja Centro", "amount": 150, "fee_amount": 5, "receipt_ref": "COMP-1", "created_by_name": "Patrícia", "reversed": false, "reversed_at": null, "reversed_reason": null }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/transfers/:id/reverse",
        auth: "Sessão · emporio:write · as mesmas permissões de quem transfere (sai de conta: só OWNER e ADMIN)",
        description: "Estorna a transferência inteira. `reason` obrigatório (422 `reason`) e `operation_key` obrigatória. Cria os dois movimentos inversos (`transferencia`, mesma transferência, \"Estorno da transferência: motivo\") com a data de hoje e estorna a tarifa, se houve (o dinheiro dela volta à conta de origem uma vez). O destino perde o valor: conta bancária sem saldo recusa com 409 `SALDO_NEGATIVO_CONFIRMAR` (reenviar com `confirmar_saldo_negativo: true`); gerência sem saldo recusa com 409 `INSUFFICIENT_CASH`, sem gravar nada. Segundo estorno com outra chave: 409 `TRANSFER_ALREADY_REVERSED`. Repetir a mesma chave devolve o mesmo resultado com 200. Transferência inexistente: 404.",
        request: `{ "operation_key": "k-21", "reason": "Valor errado" }`,
        response: `201
{ "data": { "id": "cl...", "amount": 150, "fee_amount": 5, "reversed_at": "2026-12-01T15:00:00.000Z", "reversed_reason": "Valor errado" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/intercompany/transfers",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-1: transfere dinheiro de uma empresa do grupo para outra, de conta bancária para conta bancária (gaveta e gerência entre empresas seguem recusadas, e a transferência do Caixa entre empresas recusa com 409 `EMPRESAS_DIFERENTES` e a frase \"Entre empresas, use Transferir entre empresas, no Caixa.\"). Corpo: `operation_key`, `from_bank_account_id`, `to_bank_account_id`, `amount`, `obrigacao_de_devolver` (booleano obrigatório), `parcelas` (`{ due_date, amount }`), `notes`, `receipt_ref`, `fee_amount`, `fee_establishment_id` (loja da empresa de origem) e `confirmar_saldo_negativo`. Com obrigação, `parcelas` é obrigatório (1 a 24, soma igual a `amount`: 422 `parcelas`, `TOTAL_MISMATCH` quando a soma não fecha) e nascem na mesma transação, por parcela, um título a receber na empresa de origem e um a pagar na de destino, espelhados, sem loja, com a empresa e a contraparte gravadas, nos nós de sistema \"entre empresas\". Sem obrigação, `parcelas` é proibido e o dinheiro só muda de lugar (fica fora do resultado). Contas da mesma empresa: 422 `to_bank_account_id`. Conta de outro tenant ou inexistente: 404 no campo da conta. Saldo da origem insuficiente: 409 `SALDO_NEGATIVO_CONFIRMAR` em `amount`, e reenviar com `confirmar_saldo_negativo: true` segue. Os títulos entre empresas não aparecem no A receber, no A pagar nem no Financeiro da fazenda, e pagar ou receber por elas recusa 409 `TITULO_ENTRE_EMPRESAS`. `operation_key` repetida (ou concorrente) grava uma vez só e devolve a mesma transferência com 200.",
        request: `{ "operation_key": "k-30", "from_bank_account_id": "cl...", "to_bank_account_id": "cl...", "amount": 1000, "obrigacao_de_devolver": true, "parcelas": [{ "due_date": "2027-01-10", "amount": 500 }, { "due_date": "2027-02-10", "amount": 500 }] }`,
        response: `201
{ "data": { "transfer_id": "cl...", "receivable_ids": ["cl...", "cl..."], "payable_ids": ["cl...", "cl..."] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/intercompany/transfers/:id/reverse",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-1: estorna a transferência entre empresas. `reason` obrigatório (422 `reason`) e `operation_key` obrigatória. Com baixa viva em algum dos títulos recusa 409 `TEM_DEVOLUCAO` (\"Estorne as devoluções antes.\"); senão estorna o dinheiro pelo mesmo núcleo da transferência do Caixa (e a tarifa, se houve) e cancela os títulos a receber e a pagar. Saldo do destino insuficiente: 409 `SALDO_NEGATIVO_CONFIRMAR` (reenviar com `confirmar_saldo_negativo: true`). Segundo estorno com outra chave: 409 `TRANSFER_ALREADY_REVERSED`. Repetir a mesma chave devolve o mesmo resultado com 200. Transferência que não é entre empresas, ou inexistente: 404 em `id`.",
        request: `{ "operation_key": "k-31", "reason": "Valor errado" }`,
        response: `201
{ "data": { "transfer_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/intercompany/repayments",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-1: devolve (parte de) um empréstimo entre empresas. Corpo: `operation_key`, `payable_entry_id` (o título a pagar entre empresas; o espelho a receber baixa junto), `amount`, `from_bank_account_id` (conta da empresa que deve), `to_bank_account_id` (conta da empresa que recebe), `occurred_on` (AAAA-MM-DD, opcional, nunca no futuro) e `confirmar_saldo_negativo`. Na mesma transação: uma transferência entre as duas contas e uma baixa em cada título, com o mesmo valor e a mesma data, ligadas aos movimentos da transferência. Parcial deixa os dois parciais; quitar deixa os dois pagos. Título que não é a pagar entre empresas: 422 `payable_entry_id` (`NAO_ENTRE_EMPRESAS`). Valor acima do que falta: 422 `amount` (`AMOUNT_EXCEEDS_OPEN`). Conta de saída fora da empresa que deve: 422 `from_bank_account_id`; conta de entrada fora da empresa que recebe: 422 `to_bank_account_id`. Saldo da conta de saída insuficiente: 409 `SALDO_NEGATIVO_CONFIRMAR` em `amount`. As baixas comuns (pagar, receber, estorno genérico de baixa) seguem recusando esses títulos: o único caminho de desfazer é o estorno da devolução. `operation_key` repetida (ou concorrente) grava uma vez só e devolve a mesma devolução com 200.",
        request: `{ "operation_key": "k-32", "payable_entry_id": "cl...", "amount": 300, "from_bank_account_id": "cl...", "to_bank_account_id": "cl..." }`,
        response: `201
{ "data": { "transfer_id": "cl...", "payable_payment_id": "cl...", "receivable_payment_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/intercompany/repayments/:id/reverse",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-1: estorna uma devolução entre empresas (`:id` é o `transfer_id` da devolução). `reason` obrigatório (422 `reason`) e `operation_key` obrigatória. O dinheiro volta pelos movimentos inversos do estorno da transferência e as duas baixas ganham a baixa negativa, reabrindo os dois títulos pela soma. Saldo da conta que devolve o dinheiro insuficiente: 409 `SALDO_NEGATIVO_CONFIRMAR` (reenviar com `confirmar_saldo_negativo: true`). Segundo estorno com outra chave: 409 `TRANSFER_ALREADY_REVERSED`. Repetir a mesma chave devolve o mesmo resultado com 200. Transferência que não é uma devolução, ou inexistente: 404 em `id`. Estornar a transferência de uma devolução pela rota de transferências recusa 409 `E_DEVOLUCAO`; com devolução viva, estornar a transferência original recusa 409 `TEM_DEVOLUCAO`.",
        request: `{ "operation_key": "k-33", "reason": "Valor errado" }`,
        response: `201
{ "data": { "transfer_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/intercompany/offsets",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-2: compensa, sem dinheiro, os títulos a receber da empresa contra os a pagar dela com outra empresa do grupo (categorias \"Entre empresas: a receber\" e \"a pagar\", só da dupla escolhida). Corpo: `operation_key`, `company_id`, `counterparty_company_id` (a mesma empresa: 422 `counterparty_company_id`; inexistente: 404 no campo), `receivables` e `payables` (`{ entry_id, amount }`, a parte de cada título), `occurred_on` (AAAA-MM-DD, opcional, nunca no futuro nem antes da emissão do título mais novo, contando os espelhos: 422 `occurred_on`) e `notes`. Os dois lados precisam somar o mesmo valor (422 `receivables`) e cada parte vai até o aberto (422 `AMOUNT_EXCEEDS_OPEN` em `receivables` ou `payables`). Relê tudo dentro da transação: título comum, de outra dupla, no lado errado, pago ou cancelado recusa 409 `TITULO_INDISPONIVEL` no lado do título, com `details.entry_id`, sem gravar nada. Cada baixa repete no título espelho da outra empresa, com o mesmo valor e a mesma data; na liquidação `receber` vão os a receber e os espelhos dos a pagar, e na `pagar` o inverso. Nenhum movimento de caixa. `operation_key` repetida (ou concorrente) grava uma vez só e devolve o mesmo encontro com 200. O estorno é `POST /api/v1/emporio/finance/offsets/:id/reverse` e reabre os quatro lados.",
        request: `{ "operation_key": "k-43", "company_id": "cl...", "counterparty_company_id": "cl...", "receivables": [{ "entry_id": "cl...", "amount": 500 }], "payables": [{ "entry_id": "cl...", "amount": 500 }] }`,
        response: `201
{ "data": { "offset_id": "cl...", "number": 13, "amount": 500 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/intercompany/position",
        auth: "Sessão · emporio:read · Dono, Financeiro e quem tem o dinheiro (403 para os demais)",
        description: "Entrega 4c-1: a posição entre empresas, por par (empresa, contraparte), sem compensar. Cada par traz `rights` (a receber) e `obligations` (a pagar) com `original`, `settled` (soma das baixas, o estorno é baixa negativa), `open` e `overdue` (aberto com vencimento antes de `ate`), `net` (direitos em aberto menos obrigações em aberto) e a lista `titles` com as baixas e os estornos (`offset_number`: o número do encontro de contas, quando a baixa é de um encontro, senão nulo). Filtros: `company_id` (só os pares dessa empresa; inexistente: 404 em `company_id`) e `ate` (AAAA-MM-DD, padrão hoje em Brasília; inválido: 422 em `ate`). `format=csv` baixa uma linha por título. Título cancelado fica de fora.",
        response: `200
{ "data": { "today": "2026-12-02", "until": "2026-12-02", "company_id": null, "pairs": [{ "company": { "id": "cl...", "name": "Matriz" }, "counterparty": { "id": "cl...", "name": "Filial" }, "rights": { "original": 1000, "settled": 200, "open": 800, "overdue": 0 }, "obligations": { "original": 0, "settled": 0, "open": 0, "overdue": 0 }, "net": 800, "titles": [{ "entry_id": "cl...", "direction": "receber", "installment_no": 1, "due_date": "2026-12-12", "amount": 600, "open": 400, "payments": [{ "id": "cl...", "amount": 200, "paid_at": "2026-12-02T15:00:00.000Z", "reversed": false, "offset_number": null }] }] }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/offsets/candidates",
        auth: "Sessão · emporio:read · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-2: os pares para o encontro de contas entre cliente e fornecedor. `company_id` obrigatório (422 `company_id`; inexistente ou de outra conta: 404). Casa cliente e fornecedor pelo mesmo CPF ou CNPJ (só letras e dígitos, maiúsculas; documento vazio e o consumidor final nunca casam) e devolve só os pares com aberto nos dois lados, olhando as lojas da empresa. `receivable_open` soma o fiado, as parcelas de acordo e as contas a receber avulsas do cliente; `payable_open` soma as contas avulsas, de compra e de frete (com transportadora) do fornecedor, fora de aprovação, sem lançamento direto e sem título entre empresas.",
        response: `200
{ "data": { "pairs": [{ "customer": { "id": "cl...", "name": "Ana Silva" }, "supplier": { "id": "cl...", "name": "Ana Silva ME" }, "document": "12345678909", "receivable_open": 300, "payable_open": 180 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/offsets/titles",
        auth: "Sessão · emporio:read · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-2: os títulos de cada lado do encontro. `company_id`, `customer_id` e `supplier_id` obrigatórios (422 no campo; cliente ou fornecedor de outra conta: 404 no campo). Documentos diferentes, vazios, ou cliente consumidor final: 422 `DOCUMENTOS_DIFERENTES` em `supplier_id`. `receivables` e `payables` trazem `entry_id`, `origin` (`venda`, `acordo`, `avulsa`, `compra`, `frete`), `label`, `establishment_name`, `issued_on`, `due_date`, `amount` e `open`.",
        response: `200
{ "data": { "receivables": [{ "entry_id": "cl...", "origin": "venda", "label": "Venda nº 12", "establishment_name": "Loja 1", "issued_on": "2026-12-01", "due_date": "2026-12-31", "amount": 300, "open": 300 }], "payables": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/offsets",
        auth: "Sessão · emporio:read · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-2: lista os encontros de contas, do número maior para o menor. Filtros: `company_id` (a empresa do encontro ou a contraparte dele), `kind` (`cliente_fornecedor` ou `entre_empresas`; outro valor: 422 `kind`), `from` e `to` (AAAA-MM-DD, pela data do encontro; inválida: 422 no campo). Cada encontro traz `number`, `company`, `counterparty_label`, `amount` (o valor de cada lado), `occurred_on`, `notes`, `reversed`, `reversal_reason` e `items` (`entry_id`, `side` receber ou pagar, `label`, `amount`).",
        response: `200
{ "data": { "offsets": [{ "id": "cl...", "number": 12, "kind": "cliente_fornecedor", "company": { "id": "cl...", "name": "Matriz" }, "counterparty_label": "Ana Silva e Ana Silva ME", "amount": 100, "occurred_on": "2026-12-02", "notes": null, "reversed": false, "reversal_reason": null, "items": [{ "entry_id": "cl...", "side": "receber", "label": "Venda nº 12", "amount": 100 }, { "entry_id": "cl...", "side": "pagar", "label": "Conserto do silo", "amount": 100 }] }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/offsets",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-2: compensa, sem dinheiro, o a receber do cliente contra o a pagar do fornecedor (mesmo CPF ou CNPJ). Corpo: `operation_key`, `company_id`, `customer_id`, `supplier_id`, `receivables` e `payables` (`{ entry_id, amount }`, a parte de cada título), `occurred_on` (AAAA-MM-DD, opcional, nunca no futuro nem antes da emissão do título mais novo: 422 `occurred_on`) e `notes`. A divisão é da tela: a action confere cada parte (maior que zero e até o aberto: 422 `AMOUNT_EXCEEDS_OPEN` em `receivables` ou `payables`) e que os dois lados somam o mesmo valor (422 `receivables`). Relê os títulos dentro da transação: título que mudou (recebido, pago, cancelado ou de outro cliente) recusa 409 `TITULO_INDISPONIVEL`, e conta em aprovação, 409 `CONTA_EM_APROVACAO`, sem gravar nada. Grava o encontro com número próprio, uma baixa do principal por título e nenhum movimento de caixa. `operation_key` repetida (ou concorrente) grava uma vez só e devolve o mesmo encontro com 200.",
        request: `{ "operation_key": "k-41", "company_id": "cl...", "customer_id": "cl...", "supplier_id": "cl...", "receivables": [{ "entry_id": "cl...", "amount": 100 }], "payables": [{ "entry_id": "cl...", "amount": 100 }] }`,
        response: `201
{ "data": { "offset_id": "cl...", "number": 12, "amount": 100 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/finance/offsets/:id/reverse",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-2: estorna o encontro de contas inteiro, dos dois tipos (não há estorno por título). `reason` obrigatório (422 `reason`) e `operation_key` obrigatória. Desfaz toda baixa viva do encontro e reabre os títulos. Segundo estorno com outra chave: 409 `ALREADY_REVERSED`. Repetir a mesma chave devolve o mesmo resultado com 200. Encontro inexistente ou de outra conta: 404 em `id`. Enquanto o encontro vive, o estorno genérico de baixa e o da liquidação recusam 409 `OFFSET_PAYMENT`, e cancelar a venda, a compra, a conta a pagar ou a conta a receber do título recusa 409 `TEM_ENCONTRO` com o número do encontro.",
        request: `{ "operation_key": "k-42", "reason": "Valor errado" }`,
        response: `201
{ "data": { "offset_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/charge-rules",
        auth: "Sessão · emporio:read · só OWNER e Financeiro (403 para os demais)",
        description: "Entrega 4c-3: as regras de juros e multa automáticos (nascem desligadas, nenhuma taxa é presumida): as das empresas (uma por lado, `receber` e `pagar`) e as exceções (cliente, fornecedor e título). `company_id` opcional: as exceções vêm sempre e, das empresas, só a escolhida.",
        response: `200
{ "data": { "rules": [{ "id": "cl...", "side": "receber", "company_id": "cl...", "customer_id": null, "supplier_id": null, "entry_id": null, "active": true, "fine_pct": 2, "interest_month_pct": 1, "grace_days": 0 }] }, "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/v1/emporio/finance/charge-rules",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 `FORBIDDEN` para os demais)",
        description: "Entrega 4c-3: grava a regra de UM alvo, criando ou mudando a que já existe. Alvo: `{ company_id, side }` (o lado é obrigatório: 422 `side`), `{ customer_id }` (só vale ao receber), `{ supplier_id }` (só vale ao pagar) ou `{ entry_id }` (o lado é o do título, que precisa ser elegível: 422 `CHARGE_RULE_ENTRY_NOT_ELIGIBLE` em `entry_id`). Mais de um alvo, ou nenhum: 422. `side` contrário ao do cliente ou do fornecedor: 422 `side`. Alvo de outra conta ou inexistente: 404 no campo. Corpo: `active`, `fine_pct` (0 a 100, 2 casas), `interest_month_pct` (0 a 100, 3 casas) e `grace_days` (0 a 365), cada um com 422 no próprio campo. Regra com `active: false` é \"isento\": vence a da empresa e não cobra nada. A mais específica vence (título, cliente ou fornecedor, empresa), sem herança campo a campo. O Histórico guarda o antes e o depois (`encargos.regra`).",
        request: `{ "company_id": "cl...", "side": "receber", "active": true, "fine_pct": 2, "interest_month_pct": 1, "grace_days": 0 }`,
        response: `200
{ "data": { "rule": { "id": "cl...", "side": "receber", "company_id": "cl...", "customer_id": null, "supplier_id": null, "entry_id": null, "active": true, "fine_pct": 2, "interest_month_pct": 1, "grace_days": 0 } }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/finance/charge-rules",
        auth: "Sessão · emporio:write · só OWNER e Financeiro (403 `FORBIDDEN` para os demais)",
        description: "Entrega 4c-3: remove a exceção de um cliente, fornecedor ou título (`customer_id`, `supplier_id` ou `entry_id` na query); o alvo volta a seguir a regra da empresa. A regra da empresa não se remove, só se desliga: 422 `CHARGE_RULE_COMPANY_KEEP`. Regra que não existe: 404. Sem alvo, ou com mais de um: 422. Vai ao Histórico (`encargos.regra_removida`).",
        response: `200
{ "data": { "removed": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/finance/charges",
        auth: "Sessão · emporio:read · quem pode dar baixa no título (receber: quem vende na loja do título ou mexe no dinheiro; pagar: gestão da loja ou dinheiro) · o Administrativo só os títulos a receber",
        description: "Entrega 4c-3: a prévia dos juros e da multa de cada título na data pedida. `entry_ids` (separados por vírgula, de 1 a 100: 422 `entry_ids`) e `date` (AAAA-MM-DD, obrigatória: 422 `date`). Título que não existe ou que o ator não pode ver: 404 `entry_ids`. Por título: `entry_id`, `elegivel` (o título aceita encargo: pendente, de uma empresa só e sem liquidação; vale mesmo com a regra da empresa desligada, e é o que permite pôr uma exceção no título), `ativo`, `origem` (`titulo`, `cliente`, `fornecedor` ou `empresa`), `fine_pct`, `interest_month_pct`, `grace_days`, `dias_atraso` (dias corridos desde o vencimento), `multa_sobre_aberto` e `juros_sobre_aberto` (em reais, sobre o aberto inteiro; juros simples, mês de 30 dias, depois da carência). Sem regra ativa, ou título que não aceita encargo: `ativo: false`, `origem` e os percentuais nulos, encargos zero.",
        response: `200
{ "data": { "charges": [{ "entry_id": "cl...", "elegivel": true, "ativo": true, "origem": "empresa", "fine_pct": 2, "interest_month_pct": 1, "grace_days": 0, "dias_atraso": 40, "multa_sobre_aberto": 20, "juros_sobre_aberto": 13.33 }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/payables/:id/carrier",
        auth: "Sessão · emporio:write · OWNER e Gerente geral (403 para os demais)",
        description: "Entrega 4c-2: define a transportadora (`supplier_id`, ou `null` para tirar) de uma conta de frete pendente, para o frete poder entrar no encontro de contas. `operation_key` obrigatória. Conta que não é de frete: 422 `NOT_FREIGHT` em `entry_id`; conta não pendente: 422 `NOT_PENDING`; em aprovação: 409 `CONTA_EM_APROVACAO`; fornecedor inexistente: 404 `supplier_id`; arquivado: 422 `supplier_id`. A `operation_key` fica no Histórico (`conta.transportadora`): repetir a mesma chave com o mesmo fornecedor devolve `replayed: true` sem regravar; a mesma chave com outro fornecedor, ou em outra conta, recusa 409 `CONFLICT` em `operation_key`. Chave nova com o fornecedor que já está gravado também devolve `replayed: true`, sem histórico.",
        request: `{ "operation_key": "k-40", "supplier_id": "cl..." }`,
        response: `200
{ "data": { "entry_id": "cl...", "supplier_id": "cl...", "replayed": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/payables/:id/payee",
        auth: "Sessão · emporio:write · OWNER e Gerente geral (403 para os demais), a mesma de `POST /emporio/payables/:id/carrier`",
        description: "C162: muda para quem é uma conta a pagar que já existe, mesmo paga (corrige as antigas \"Sem destinatário\"). Corpo: `supplier_id` (fornecedor ativo) OU `other_name` (nome livre, até 200 caracteres), um dos dois. Vale para a conta avulsa, a de despesa fixa e o lançamento direto de saída, aberta, parcial ou paga, inclusive com o mês fechado (não muda valor, data nem classificação). Conta de compra ou de frete: 422 `supplier_id` com \"O fornecedor desta conta vem da compra.\"; conta do Vendeu, Pagou: 422 `supplier_id`; os dois campos juntos: 422 `supplier_id`; nenhum dos dois: 422 `supplier_id` com \"Escolha para quem é a conta: um fornecedor ou o nome de quem recebe.\"; nome acima de 200 caracteres: 422 `other_name`; fornecedor inexistente ou de outro tenant: 404 `supplier_id`; arquivado: 422 `supplier_id`; conta inexistente ou de outro tenant: 404 `entry_id`. Grava no Histórico (`conta.destinatario`). A resposta é a conta a pagar atualizada.",
        request: `{ "supplier_id": "cl..." }`,
        response: `200
{ "data": { "entry_id": "cl...", "origin": "avulsa", "supplier_id": "cl...", "supplier_name": "Fornecedor X", "situation": "liquidada" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/counts",
        auth: "Sessão · emporio:read · quem tem a loja no vínculo",
        description: "Histórico das conferências de gaveta, da mais recente. Filtros: `establishment_id`, `limit`. Paginação (desde 18/11/2026): `page` (padrão 1; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`, pela data da conferência; outro valor: 422 em `order`). Sem `page` nem `per_page`, o `limit` antigo (máximo 500) continua valendo como tamanho da primeira página. O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. O Administrativo recebe só as conferências dos turnos que abriu.",
        response: `200
{ "data": [{ "id": "cl...", "establishment_id": "cl...", "expected": 200, "counted": 190, "difference": -10, "justification": "Troco errado" }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/counts",
        auth: "Sessão · emporio:write · OWNER, ADMIN e OPERADOR com a loja no vínculo · o Administrativo só no turno que abriu",
        description: "Conferência livre de um caixa (`cash_register_id`, obrigatório: 422 `cash_register_id`), dentro do turno aberto dele (sem turno: 409 `CASH_CLOSED`); não encerra o turno. `expected` é o saldo do caixa no momento e `difference` é `counted` menos `expected`. `counted` negativo: 422 `counted`. Diferença diferente de zero exige `justification` (422 `justification`) e grava um movimento de ajuste (`conferencia`) no caixa e no turno e o lançamento pago \"Diferença de caixa\" (receita se sobra, despesa se falta). A resposta traz `kind: \"livre\"`, `cash_register_id` e `cash_session_id`.",
        request: `{ "cash_register_id": "cl...", "counted": 190, "justification": "Troco errado" }`,
        response: `201
{ "data": { "id": "cl...", "kind": "livre", "expected": 200, "counted": 190, "difference": -10 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/registers",
        auth: "Sessão · emporio:read · quem tem a loja no vínculo",
        description: "Os caixas numerados da loja (`establishment_id`, obrigatório: 422), por número: `id`, `number`, `nome` (\"Caixa 2\"), `saldo` (soma dos movimentos do caixa, nada gravado) e `turno_aberto` (`{ id, aberto_por: { id, name }, aberto_em, vendas, vendas_total }`, ou nulo; `vendas` é `[{ forma, valor }]` por forma das vendas concluídas do turno, desde 16/11/2026). Toda loja nasce com o Caixa 1. Para o Administrativo, fora do turno que ele abriu: `saldo` `null`, `vendas` `[]` e `vendas_total` `null`.",
        response: `200
{ "data": [{ "id": "cl...", "number": 1, "nome": "Caixa 1", "saldo": 120, "turno_aberto": { "id": "cl...", "aberto_por": { "id": "cl...", "name": "Ana" }, "aberto_em": "2026-11-05T11:00:00.000Z", "vendas": [{ "forma": "PIX", "valor": 684 }, { "forma": "Fiado", "valor": 99.7 }], "vendas_total": 783.7 } }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/registers",
        auth: "Sessão · emporio:write · Gestor da loja para cima",
        description: "Cria o próximo caixa da loja: `number` é o maior da loja mais um. Loja arquivada: 422 `establishment_id`.",
        request: `{ "establishment_id": "cl..." }`,
        response: `201
{ "data": { "id": "cl...", "number": 2, "nome": "Caixa 2", "saldo": 0, "turno_aberto": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/sessions",
        auth: "Sessão · emporio:read · quem tem a loja no vínculo",
        description: "Os turnos de caixa das lojas visíveis, do mais recente (até 100). Filtros: `establishment_id`, `status` (`open` ou `closed`; outro valor: 422 `status`). Cada turno traz o caixa (`number`, `nome`), quem abriu e quando, `opening_expected`, `opening_counted`, `reinforcement`, o encerramento (`closed_at`, `closed_by`, `closing_expected`, `closing_counted`, `malote_amount`), `balance` (saldo do caixa agora) e `handovers` (sangrias e malote). O Administrativo recebe só os turnos que abriu, com `balance` `null` no encerrado. `handovers` traz também as sangrias desfeitas, com `status` `undone`.",
        response: `200
{ "data": [{ "id": "cl...", "nome": "Caixa 1", "status": "open", "opening_counted": 100, "reinforcement": 0, "balance": 150, "handovers": [] }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/sessions",
        auth: "Sessão · emporio:write · quem trabalha na loja (o Caixa incluso) · o Administrativo em todas",
        description: "Abre o turno do caixa com o troco contado (`counted`, zero ou mais: 422 `counted`). Abrir é conferir o troco: `reinforcement` (opcional) sai da gerência da loja e entra no caixa antes do esperado ser calculado (gerência sem o valor: 409 `INSUFFICIENT_CASH` em `reinforcement`, \"Não há dinheiro suficiente para isso.\"); o esperado é o saldo do caixa depois do reforço, e a diferença segue a conferência (422 `justification`, ajuste e \"Diferença de caixa\"). Grava a contagem `kind: abertura`. Um turno aberto por caixa: 409 `SESSION_ALREADY_OPEN` em `cash_register_id` (\"Este caixa já está aberto.\"), também em duas aberturas simultâneas. Caixa de loja de outra pessoa: 403. `operation_key` obrigatória: repetir devolve o turno com 200, também com as duas chamadas em paralelo; a chave já usada noutro caixa: 409 `OPERATION_KEY_REUSED` em `operation_key` (vale igual para sangria, encerramento e confirmação). Para o Administrativo, a contagem que não bate e vem sem justificativa é recusada em `justification` sem dizer o valor esperado, e o reforço maior que o dinheiro da gerência é recusado sem dizer o saldo. A resposta traz `expired_payment_requests`, sempre 0 na abertura.",
        request: `{ "operation_key": "k-30", "cash_register_id": "cl...", "counted": 100, "reinforcement": 50 }`,
        response: `201
{ "data": { "id": "cl...", "status": "open", "opening_expected": 100, "opening_counted": 100, "reinforcement": 50, "expired_payment_requests": 0 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/sessions/:id",
        auth: "Sessão · emporio:read · quem tem a loja no vínculo",
        description: "Um turno, no formato da listagem, com as entregas (sangrias e malote). Turno de outra conta ou de loja fora do vínculo: 404. Para o Administrativo, turno aberto por outra pessoa: 404; no encerrado, `balance` vem `null`. Traz também `pending_payment_requests`: os pedidos de pagamento pendentes desta gaveta, que o encerramento venceria (0 no turno fechado). Só esta rota traz o campo; a listagem não.",
        response: `200
{ "data": { "id": "cl...", "nome": "Caixa 1", "status": "closed", "closing_counted": 120, "malote_amount": 100, "handovers": [{ "kind": "malote", "amount": 100, "status": "pending" }], "pending_payment_requests": 0 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/sessions/:id/report",
        auth: "Sessão · emporio:read · quem tem a loja no vínculo",
        description: "Os dados do relatório de fechamento do turno (A4 e bobina): loja, caixa, operador, abertura e encerramento, troco inicial e reforço, vendas por forma, fiado recebido, sangrias (uma por linha, com `confirmada` e `na_hora`), `gavetas_enviadas` e `gavetas_recebidas` (desde a Onda 4: o dinheiro passado para outra gaveta e o recebido de outra, cada linha com `em`, `valor` e `gaveta`, \"Caixa N da loja\"), devoluções, cancelamentos e despesas em dinheiro, `compras_dinheiro` (compras pagas da gaveta), `estornos_dinheiro` e `outros_dinheiro` (entrada menos saída, podem ser negativos; `outros_dinheiro` é todo movimento da gaveta sem linha própria), esperado, contado, diferença, justificativa, malote e troco que ficou. Turno aberto: os campos do encerramento vêm `null`. Turno de outra conta ou de loja fora do vínculo: 404. Para o Administrativo, turno aberto por outra pessoa: 404. A sangria desfeita (Q703) sai de `sangrias` e vai para `sangrias_desfeitas` (`em`, a hora da sangria, e `valor`); os dois movimentos dela se anulam no esperado. Em cada item de `sangrias`, `na_hora` é `true` quando o dinheiro entrou no destino na hora, sem ninguém confirmar (o `auto_confirmed` da entrega).",
        response: `200
{ "data": { "caixa": "Caixa 1", "troco_inicial": 100, "vendas_por_forma": [{ "forma": "Dinheiro", "valor": 70 }], "sangrias": [{ "em": "2026-11-04T15:00:00.000Z", "valor": 40, "confirmada": false, "na_hora": false }], "sangrias_desfeitas": [{ "em": "2026-11-04T16:00:00.000Z", "valor": 20 }], "esperado": 110, "contado": 110, "diferenca": 0, "malote": 60, "troco_que_ficou": 50 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/sessions/:id/withdrawals",
        auth: "Sessão · emporio:write · quem trabalha na loja (o Caixa incluso) · o Administrativo só no turno que abriu",
        description: "Sangria: o dinheiro sai do caixa (movimento `sangria`, no turno) numa entrega. Na loja sem a chave `handover_confirmation_required` (o padrão, Q695) ela já nasce `confirmed`, com `auto_confirmed` verdadeiro, e o dinheiro entra na hora em \"Com a gerência\" ou na conta; com a chave ligada, fica `pending` e só entra quando alguém confirma. `amount` maior que zero (422 `amount`) e até o saldo do caixa (409 `INSUFFICIENT_CASH` em `amount`). Turno encerrado: 409 `SESSION_CLOSED`. `operation_key` obrigatória: repetir devolve a entrega com 200, com o mesmo destino. `bank_account_id` (opcional, desde a Onda 4): leva a sangria para uma conta bancária em vez da gerência; a conta precisa existir (404 `bank_account_id`), estar ativa (422 `bank_account_id`) e ser da empresa da loja do turno (409 `EMPRESAS_DIFERENTES` em `bank_account_id`). A entrega devolve `bank_account_id` e `bank_account_name` (nulos quando vai à gerência).",
        request: `{ "operation_key": "k-31", "amount": 300, "notes": "Notas de 100", "bank_account_id": "cl..." }`,
        response: `201
{ "data": { "id": "cl...", "kind": "sangria", "amount": 300, "status": "confirmed", "auto_confirmed": true, "session_open": true, "bank_account_id": "cl...", "bank_account_name": "Conta Principal" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/sessions/:id/drawer-transfers",
        auth: "Sessão · emporio:write · quem abriu o turno de origem ou o gestor da loja (loja sem papel Caixa: qualquer vendedor da loja) · o Administrativo só no turno que abriu",
        description: "Passa dinheiro da gaveta deste turno para a de outro turno aberto, de outro caixa, numa loja ativa da mesma empresa (pode ser a mesma loja). Grava uma transferência com as duas gavetas e dois movimentos `transferencia`, cada um no turno do seu lado; não toca o Financeiro. `to_session_id` obrigatório (422 `to_session_id`): o mesmo caixa, 422 \"Escolha outra gaveta.\"; turno de destino inexistente ou encerrado, 422 \"A gaveta de destino não está com o turno aberto.\" (conferido de novo na gravação); empresa diferente, 409 `EMPRESAS_DIFERENTES` em `to_session_id`. `amount` maior que zero (422 `amount`) e até o saldo da gaveta de origem (409 `INSUFFICIENT_CASH` em `amount`). Turno de origem encerrado: 409 `SESSION_CLOSED`. Outro operador, sem ser o gestor, na loja com papel Caixa: 403 `NOT_SESSION_OWNER`. `operation_key` obrigatória: repetir devolve a mesma transferência com 200. Não há estorno (o estorno da transferência recusa com 422): transfira de volta. A resposta é a transferência, com `from` e `to` levando `establishment_id` e `cash_register_id`.",
        request: `{ "operation_key": "k-41", "to_session_id": "cl...", "amount": 50, "notes": "Troco" }`,
        response: `201
{ "data": { "id": "cl...", "amount": 50, "from": { "establishment_id": "cl...", "cash_register_id": "cl..." }, "to": { "establishment_id": "cl...", "cash_register_id": "cl..." } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/sessions/:id/drawer-targets",
        auth: "Sessão · emporio:read · quem tem a loja do turno no vínculo",
        description: "As gavetas para onde este turno pode passar dinheiro: os turnos abertos dos outros caixas das lojas ativas da mesma empresa. Cada item traz `session_id`, `establishment_id`, `establishment_name` e `register_number`. Não traz o próprio caixa, turno encerrado nem loja de outra empresa. Turno inexistente ou de outra conta: 404.",
        response: `200
{ "data": [{ "session_id": "cl...", "establishment_id": "cl...", "establishment_name": "Loja Centro", "register_number": 2 }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/sessions/:id/close",
        auth: "Sessão · emporio:write · quem abriu, o Gestor da loja para cima, ou qualquer um da loja quando ela não tem usuário Caixa · o Administrativo só no turno que abriu",
        description: "Encerra o turno. `closing_expected` é o saldo do caixa; a contagem (`kind: encerramento`) segue a regra da conferência (422 `justification`, ajuste e \"Diferença de caixa\"). `malote_amount` (zero ou mais, até o contado: 422 `MALOTE_TOO_BIG` em `malote_amount`) sai do caixa numa entrega; o resto fica como troco do próximo turno. Quem não pode: 403 `NOT_SESSION_OWNER` (\"Só quem abriu o caixa ou o gestor da loja encerra este turno.\"). Já encerrado: 409 `SESSION_CLOSED`. `operation_key` obrigatória: repetir devolve o turno encerrado. Os pedidos de pagamento pendentes que usam esta gaveta, mesmo entre várias origens, passam a `vencido` junto com o encerramento (os que não a usam continuam pendentes), as contas voltam ao a pagar e quem pediu recebe um email, cuja falha não desfaz o encerramento. A resposta traz `expired_payment_requests`, quantos este encerramento venceu (a repetição devolve o mesmo número e não avisa de novo). O malote segue a chave da loja (Q695): sem `handover_confirmation_required`, já entra na hora com a gerência, confirmado; com ela, fica aguardando.",
        request: `{ "operation_key": "k-32", "counted": 120, "malote_amount": 100 }`,
        response: `200
{ "data": { "id": "cl...", "status": "closed", "closing_expected": 120, "closing_counted": 120, "malote_amount": 100, "expired_payment_requests": 1 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/cash/handovers",
        auth: "Sessão · emporio:read · Gestor da loja (só as lojas dele) ou Financeiro, Gerente geral e Dono (todas as visíveis)",
        description: "Sangrias e malotes das lojas visíveis. `status`: `pending` (o padrão, da mais antiga) ou `confirmed` (da mais recente); outro valor: 422 `status`. Filtro: `establishment_id`. Paginação (desde 18/11/2026): `page` (padrão 1; além da última devolve a última), `per_page` (20, 40, 80 ou 100, padrão 20; outro valor: 422 em `per_page`) e `order` (`desc`, o padrão, ou `asc`, sem ele as pendentes vêm da mais antiga e as confirmadas da mais recente; outro valor: 422 em `order`). O `meta` traz `total` (as linhas do filtro, antes de paginar), `page` (a efetiva) e `per_page`. Cada entrega traz `status` (`pending`, `confirmed` ou `undone`; a desfeita vence as outras), `undone_at`, `undone_by_user_id`, `session_open` (o turno dela segue aberto) e `auto_confirmed` (entrou na hora, sem ninguém conferir o valor; continua verdadeiro se depois for desfeita). `status=pending` não traz desfeita; `status=confirmed` traz a que foi confirmada e depois desfeita, como `undone`. `undone` não é valor do filtro.",
        response: `200
{ "data": [{ "id": "cl...", "kind": "malote", "amount": 100, "status": "pending", "undone_at": null, "undone_by_user_id": null, "session_open": false, "auto_confirmed": false, "register_number": 1, "establishment_name": "Loja Centro" }], "meta": { "total": 45, "page": 1, "per_page": 20 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/handovers/:id/confirm",
        auth: "Sessão · emporio:write · Gestor da loja da entrega, Financeiro, Gerente geral ou Dono (o Caixa não: 403)",
        description: "O gerente ou o Financeiro confirma o valor recebido (`received_amount`, zero ou mais), que entra em \"Com a gerência\" (movimento `entrega_gerencia`) ou, na sangria com `bank_account_id`, na conta bancária (movimento `sangria`). `difference` = recebido menos o entregue; diferente de zero exige `notes` (422 `notes`) e vira \"Diferença de caixa\" (despesa se faltou, receita se sobrou). Já confirmada: 409 `HANDOVER_ALREADY_CONFIRMED`. `operation_key` obrigatória: repetir devolve a entrega confirmada. Sangria desfeita: 409 `ENTREGA_DESFEITA` (\"Esta sangria foi desfeita: não há o que confirmar.\"). A que entrou na hora (loja sem a chave) já está confirmada.",
        request: `{ "operation_key": "k-33", "received_amount": 95, "notes": "Faltou uma nota de 5" }`,
        response: `200
{ "data": { "id": "cl...", "status": "confirmed", "received_amount": 95, "difference": -5 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/cash/handovers/:id/undo",
        auth: "Sessão · emporio:write · quem fez a sangria ou o Gestor da loja para cima",
        description: "Desfaz a sangria com o turno dela aberto (Q703), sem corpo. Vale para a que entrou na hora e para a que ainda aguarda confirmação; a que alguém confirmou não se desfaz, mesmo com o valor igual. O dinheiro volta ao caixa e sai do destino (gerência ou conta) por dois movimentos inversos; nada é apagado, a entrega passa a `undone` e vai ao Histórico (`caixa.desfazer_sangria`). Já desfeita: 200 com a mesma entrega. Recusas, sem `field`: 404 `NOT_FOUND` (inexistente ou de loja fora do vínculo); 403 `FORBIDDEN`; 409 `NAO_E_SANGRIA` (o malote não se desfaz); 409 `SESSION_CLOSED`; 409 `SANGRIA_COM_DIFERENCA` (confirmada com valor diferente); 409 `SANGRIA_CONFIRMADA` (\"Esta sangria já foi confirmada por quem recebeu e não pode ser desfeita.\"); 409 `SEM_SALDO_NO_DESTINO` (o dinheiro já saiu do destino); 409 `MOVIMENTO_CONCILIADO` (desfaça a conciliação antes).",
        response: `200
{ "data": { "id": "cl...", "kind": "sangria", "amount": 300, "status": "undone", "undone_at": "2026-11-04T16:00:00.000Z", "undone_by_user_id": "cl...", "session_open": true, "auto_confirmed": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/pastures",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lista pastos ativos de uma fazenda. property_id é obrigatório. meta.area_summary traz a soma das áreas x tamanho total da fazenda.",
        response: `200
{ "data": [{ "id": "cl...", "property_id": "cl...", "name": "Pasto da Sede", "area_hectares": 25, "archived_at": null }], "meta": { "total": 1, "area_summary": { "total_area": 120.5, "distributed_area": 25, "remaining_area": 95.5, "over_allocated": false } } }`,
      },
      {
        method: "POST",
        path: "/api/v1/pastures",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cadastra pasto. area_hectares (> 0) e property_id são obrigatórios. Não bloqueia se a soma dos pastos ultrapassar o tamanho da fazenda: meta.area_summary.over_allocated só avisa.",
        request: `{ "name": "Pasto da Sede", "area_hectares": 25, "property_id": "cl..." }`,
        response: `201
{ "data": { "id": "cl...", "property_id": "cl...", "name": "Pasto da Sede", "area_hectares": 25 }, "meta": { "area_summary": { "total_area": 120.5, "distributed_area": 25, "remaining_area": 95.5, "over_allocated": false } } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/pastures/:id",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Edita nome/tamanho do pasto.",
        request: `{ "area_hectares": 30 }`,
        response: `200
{ "data": { "id": "cl...", "area_hectares": 30 }, "meta": { "area_summary": { "total_area": 120.5, "distributed_area": 30, "remaining_area": 90.5, "over_allocated": false } } }`,
      },
      {
        method: "POST",
        path: "/api/v1/pastures/:id/archive",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Desativa o pasto (não deleta). Idempotente. Pasto com gado (qualquer dono ou situação) é recusado com 409 PASTO_OCUPADO: transfira as cabeças antes.",
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-08-04T12:00:00.000Z" }, "meta": { "area_summary": { "total_area": 120.5, "distributed_area": 0, "remaining_area": 120.5, "over_allocated": false } } }`,
      },
    ],
  },
  {
    title: "Meu Empório: Gestão de Máquinas",
    note: "A máquina usada é um produto de unidade única com ficha (código MAQ-000001). O custo nunca é gravado: é a soma da entrada com as linhas de custo ativas. Ler exige qualquer função do Empório menos o Caixa; escrever exige Dono, Gerente geral, Gestor da loja ou Vendedor com a chave Lançar compra, na loja da máquina. Máquina fora do alcance ou de outra conta: 404. Máquina se vende e se compra uma por vez, pelos mesmos endpoints de venda e compra.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/emporio/used-machines",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado · Caixa: 403",
        description: "Lista as máquinas não arquivadas das lojas visíveis. Filtros: `establishment_id` (loja fora do alcance: 404) e `stage` (`em_reforma`, `disponivel`, `vendida`; outro valor: 422 em `stage`). `summary` conta e soma o custo só das não vendidas e não muda com o filtro de situação. `entry_state`: `recebida`, `compra_pendente` ou `aguardando_nota`.",
        response: `200
{ "data": { "machines": [{ "id": "cl...", "code": "MAQ-000001", "name": "Trator MF 275 2010 (MAQ-000001)", "machine_type": "trator", "establishment_id": "cl...", "establishment_name": "Loja Centro", "stage": "disponivel", "entry_state": "recebida", "entry_date": "2026-12-22", "days_in_stock": 0, "cost_total": 50800, "price": 70000, "cost_above_price": false }], "summary": { "count": 1, "capital": 50800 } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/used-machines",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Cadastra a máquina e a entrada dela numa transação só. `operation_key` é obrigatória: repetir a chave devolve a máquina gravada com 200, sem escrever nada (primeira vez: 201). `entry_mode`: `purchase` (compra agora, exige `purchase` com `supplier_id`; `payment` é o mesmo de `POST /api/v1/emporio/purchases`), `awaiting_invoice` (a entrada vem depois, por uma compra) ou `owned` (já era nossa: exige `entry_cost` e `entry_date`, não futura, e não gera dinheiro). `machine_type`: `trator`, `colheitadeira`, `plantadeira`, `pulverizador`, `implemento` ou `outro`. `year` entre 1900 e o ano que vem. `stage`: `em_reforma` (padrão) ou `disponivel`. `price` só de quem é Gestor da loja, Gerente geral ou Dono (403 em `price`). Recusas com `field` pelo nome do campo, os de `purchase` sem prefixo (`supplier_id`, `purchased_at`, `item_total`); a recusa que a compra daria em `items` sai em `item_total`. Sem `purchase` na compra agora: 422 `purchase`. As recusas do pagamento são as de `POST /purchases` (inclusive 409 `SALDO_NEGATIVO_CONFIRMAR`, com `confirmar_saldo_negativo` dentro de `purchase`). Conflito de gravação: 409 `CONFLITO`. Máquina comprada a prazo por quem não mexe no dinheiro avisa o Financeiro por push ou WhatsApp. Fiscal não cadastra; o Administrativo com a chave compra só a prazo (pagamento no ato: 403 em `payment`).",
        request: `{ "operation_key": "k-123", "establishment_id": "cl...", "machine_type": "trator", "brand": "MF", "model": "275", "year": 2010, "serial": null, "hour_meter": 1500, "stage": "em_reforma", "notes": null, "price": 70000, "entry_mode": "purchase", "purchase": { "supplier_id": "cl...", "purchased_at": "2026-12-22", "received": true, "freight": 800, "item_total": 50000, "payment": { "kind": "a_prazo", "due_date": "2027-01-22" } } }`,
        response: `201
{ "data": { "id": "cl...", "code": "MAQ-000001", "stage": "em_reforma", "entry_state": "recebida", "cost_total": 50800, "cost_acquisition": 50800, "cost_repair": 0, "entry": { "mode": "purchase", "purchase_id": "cl...", "cost": 50800 }, "costs": [], "sale": null, "attachments": [] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/used-machines/:id",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado · Caixa: 403",
        description: "A ficha: os campos da lista mais `emporio_product_id`, `presentation_id`, `brand`, `model`, `year`, `serial`, `hour_meter`, `notes`, `archived_at`, `entry`, `costs` (com `origin` `estoque`, `conta` ou `conta_ligada`, `amount`, `entry_status`, `canceled_at`, `can_undo` e `undo_group`: `{ count, total }` quando desfazer a linha leva junto as outras parcelas ligadas da mesma nota e do mesmo centro anterior, contando ela; `null` nos demais casos), `cost_acquisition`, `cost_repair`, `sale` (número, preço, custo e margem) e `attachments`.",
        response: `200
{ "data": { "id": "cl...", "code": "MAQ-000001", "brand": "MF", "model": "275", "cost_total": 52000, "costs": [{ "id": "cl...", "kind": "servico", "description": "Retífica do motor", "occurred_at": "2026-12-22", "amount": 1200, "origin": "conta", "stock_movement_id": null, "financial_entry_id": "cl...", "entry_status": "pending", "canceled_at": null, "can_undo": true, "undo_group": null }], "sale": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/emporio/used-machines/:id",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Edita só o que vier: `machine_type`, `brand`, `model`, `year`, `serial`, `hour_meter`, `stage`, `notes`, `price`, `entry_date` e `entry_cost`. Loja, forma de entrada e compra não se mudam por aqui (são ignoradas). `year`, `serial`, `hour_meter`, `notes` e `price` nulos apagam. `entry_date` e `entry_cost` só corrigem a entrada de máquina que já era nossa: numa máquina comprada, valor diferente do lido é 422 no campo. Mudar o `price` é do Gestor da loja para cima (403 em `price`). Vendida: 409 `MACHINE_SOLD`. Arquivada: 409 `MACHINE_ARCHIVED`. Conflito: 409 `CONFLITO`.",
        request: `{ "stage": "disponivel", "price": 68000, "hour_meter": 1520 }`,
        response: `200
{ "data": { "id": "cl...", "stage": "disponivel", "price": 68000 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/used-machines/:id/archive",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Arquiva um cadastro feito por engano (e o produto dele), sem corpo. A máquina que já era nossa pode ser arquivada com a entrada informada: a movimentação `implantacao` é cancelada na mesma transação (mesmo com a data da compra em mês fechado) e sai do saldo da loja; vale também depois de a venda dela ser cancelada. A ficha arquivada volta com `entry`, `entry_date`, `cost_acquisition` e `days_in_stock` nulos. Com compra, mesmo ainda não recebida: 409 `MACHINE_HAS_ENTRY` (cancele a compra em Compras antes). Com custo não desfeito: 409 `MACHINE_HAS_COST`. Vendida: 409 `MACHINE_SOLD`. Já arquivada: 409 `MACHINE_ARCHIVED`. Conflito: 409 `CONFLITO`.",
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-12-22T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/used-machines/:id/costs",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Lança um custo de reforma; devolve a ficha com 201. `kind`: `peca_estoque`, `peca_comprada`, `servico`, `pneu`, `pintura` ou `outro`. `occurred_at` (padrão hoje, nunca futura; mês fechado: 409 `PERIODO_FECHADO`). Três formas. Peça do estoque (`kind` `peca_estoque`): `operation_key`, `product_id` (o id do produto do Empório), `presentation_id` (peça fechada), `quantity` e `base_unit` opcional (a unidade em que a tela montou a quantidade; se o produto mudou, 409 `UNIT_CHANGED`); sai do estoque pelo custo vigente (422 `PART_WITHOUT_COST` em `product_id`; 409 `INSUFFICIENT_STOCK` em `quantity`; produto que é máquina: 409 `USE_MACHINE_PAGE`). Conta nova: `operation_key`, `supplier_id`, `amount`, `due_date` e `description`; nasce conta a pagar no centro Estoque de máquinas usadas. Ligar conta já lançada: `financial_entry_id`, sem chave de operação (o segundo toque devolve 409 `COST_ALREADY_LINKED` em `financial_entry_id`); parcelas da mesma nota e centro vão juntas; conta que não é avulsa da loja ou está cancelada: 422 `ENTRY_NOT_LINKABLE`; `kind` `peca_estoque` não vale. Administrativo só liga a conta que lançou e que não tem pagamento, contando todas as parcelas do grupo: 403 `FORBIDDEN` em `financial_entry_id`. A `operation_key` repetida devolve a ficha sem gravar; em outra máquina, 409 `CONFLITO` em `operation_key`. Vendida: 409 `MACHINE_SOLD`. Arquivada: 409 `MACHINE_ARCHIVED`. Custo que gera conta a pagar, lançado por quem não mexe no dinheiro, avisa o Financeiro por push ou WhatsApp. Material de uso e consumo não é peça de máquina: 422 `PRODUTO_DE_USO_E_CONSUMO` em `product_id`.",
        request: `{ "operation_key": "k-456", "kind": "servico", "description": "Retífica do motor", "occurred_at": "2026-12-22", "supplier_id": "cl...", "amount": 1200, "due_date": "2027-01-10" }`,
        response: `201
{ "data": { "id": "cl...", "cost_repair": 1200, "costs": [{ "id": "cl...", "origin": "conta", "amount": 1200, "entry_status": "pending" }] }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/used-machines/:id/costs/:costId",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Desfaz o lançamento (a linha fica, com `canceled_at`): a peça volta ao estoque, a conta criada pela ficha é cancelada e a conta ligada volta ao centro anterior, com as parcelas da mesma nota. Conta paga criada pela ficha: 409 `COST_PAID` (estorne no A pagar antes). Já desfeito: 409 `COST_CANCELED`. Conta em aprovação: 409 `CONTA_EM_APROVACAO`; em encontro de contas: 409 `TEM_ENCONTRO`. Mês fechado: 409 `PERIODO_FECHADO`. Vendida: 409 `MACHINE_SOLD`. Arquivada: 409 `MACHINE_ARCHIVED`. Conflito: 409 `CONFLITO`. Administrativo com conta, criada na ficha ou ligada, que ele não lançou, ou conta ligada que já tem pagamento: 403 `FORBIDDEN` (a ficha já traz `can_undo` falso nela).",
        response: `200
{ "data": { "id": "cl...", "cost_repair": 0 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/used-machines/:id/linkable-entries",
        auth: "Sessão · emporio:read · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "As contas que dá para ligar à máquina (até 50): avulsas da loja dela, não canceladas e sem ficha; compra de mercadoria, despesa fixa e despesa de venda não entram. `q` busca na descrição, no nome de quem recebe, no documento e no valor (`1.200,50`). `installments_count` e `installments_total` dizem quantas parcelas da mesma nota e centro vão juntas. Administrativo só recebe as que lançou e que não têm pagamento.",
        response: `200
{ "data": [{ "id": "cl...", "description": "Pneu traseiro", "supplier_name": "Borracharia Silva", "amount": 400, "due_date": "2027-01-10T12:00:00.000Z", "status": "pending", "installments_count": 1, "installments_total": 400 }], "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/used-machines/:id/attachments/token",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Primeiro passo do envio de uma foto ou documento: devolve um token para o navegador mandar UM arquivo direto ao armazenamento privado (`put` de `@vercel/blob/client`, com `access: \"private\"` e `contentType` igual ao `mime_type`), válido por 15 minutos e só para o caminho, o tipo e até 10 MB. `mime_type`: `image/jpeg`, `image/png`, `image/webp` ou `application/pdf`. Recusas 422 em `file_name`, `mime_type` ou `size_bytes`. Vale depois da venda; máquina arquivada: 409 `MACHINE_ARCHIVED`. Sem armazenamento configurado: 503 `ATTACHMENTS_OFF`; armazenamento fora do ar: 502 `ATTACHMENTS_UNAVAILABLE`. É a única resposta que traz `pathname`.",
        request: `{ "file_name": "laudo.pdf", "mime_type": "application/pdf", "size_bytes": 482133 }`,
        response: `200
{ "data": { "client_token": "...", "pathname": "..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/emporio/used-machines/:id/attachments",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Confirma o envio: confere tipo e tamanho no armazenamento e grava o anexo. Repetir devolve o mesmo anexo. Caminho que não é desta máquina: 422 em `pathname`. Arquivo que não chegou: 404 `ATTACHMENT_NOT_SENT` em `pathname`. Tipo ou tamanho proibido no armazenamento: o arquivo é apagado e a resposta é 422 em `mime_type` ou `size_bytes`. Anexo já apagado: 409 `ATTACHMENT_DELETED`. Máquina arquivada: 409 `MACHINE_ARCHIVED`. Também 503 `ATTACHMENTS_OFF`, 502 `ATTACHMENTS_UNAVAILABLE` e 409 `CONFLITO`.",
        request: `{ "pathname": "...", "file_name": "laudo.pdf" }`,
        response: `201
{ "data": { "id": "cl...", "file_name": "laudo.pdf", "mime_type": "application/pdf", "size_bytes": 482133, "created_at": "2026-12-22T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/emporio/used-machines/:id/attachments/:attachmentId",
        auth: "Sessão · emporio:read · perfil emporio · recurso `emporio` liberado · Caixa: 403",
        description: "O arquivo em si, com o tipo gravado, `Content-Disposition: inline` com o nome, `Cache-Control: private, no-store` e `X-Content-Type-Options: nosniff`. `?size=thumb` devolve a foto reduzida em WebP, com o lado maior de 320 px e `Cache-Control: private, max-age=86400`; PDF e foto que não dá para reduzir vêm inteiros. Anexo apagado ou de outra máquina: 404 `NOT_FOUND`; arquivo que sumiu do armazenamento: 404 `ATTACHMENT_FILE_MISSING`. Também 503 `ATTACHMENTS_OFF` e 502 `ATTACHMENTS_UNAVAILABLE`.",
        response: `200
(os bytes do arquivo)`,
      },
      {
        method: "DELETE",
        path: "/api/v1/emporio/used-machines/:id/attachments/:attachmentId",
        auth: "Sessão · emporio:write · Dono, Gerente geral, Gestor da loja, e Vendedor ou Administrativo com a chave Lançar compra",
        description: "Tira o anexo da ficha e apaga o arquivo do armazenamento. Vale depois da venda. Já apagado: 404. Também 503 `ATTACHMENTS_OFF` e 409 `CONFLITO`.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Rebanho: Categorias e Lotes",
    note: "Desde 2026-08-04 existe UM modelo de rebanho (AnimalBatch): sempre categoria + quantidade, com brinco opcional para quem trabalha com brinco (lote de 1 cabeça). O modelo `Animal` e o campo `status` deixaram de existir. Cadastrar um lote não cria um registro por cabeça: guarda categoria, quantidade e peso médio.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/animal-categories",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lista as categorias de rebanho do tenant. Cada tenant nasce com um conjunto padrão no seed e pode criar as próprias.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Bezerro", "active": true }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/animal-categories",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cria uma categoria de rebanho.",
        request: `{ "name": "Novilha" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Novilha", "active": true }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/animal-categories/:id",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Renomeia ou desativa uma categoria. Desativar não apaga: categoria usada por lotes existentes continua referenciada, só deixa de ser oferecida em cadastros novos.",
        request: `{ "name": "Novilha 12-24m", "active": false }`,
        response: `200
{ "data": { "id": "cl...", "name": "Novilha 12-24m", "active": false }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Negociações (Módulo 31)",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/contacts",
        auth: "Sessão · rebanho:read · perfil fazenda ou emporio · quem é só do Empório recebe 403",
        description:
          "Lista os contatos de negociação (vendedor, comprador, frigorífico, leiloeira). Filtros opcionais: `q` (parte do nome) e `type`. Não devolve o Consumidor final do Empório. Cada contato traz os campos do cadastro PF/PJ (`person_kind`, `document`, endereços etc.) e `incomplete` (true se faltar tipo, documento ou telefone). Fora do balcão do Empório nada disso é obrigatório (§5).",
        response: `200
{ "data": [{ "id": "cl...", "name": "João da Ponte", "type": "fazendeiro", "phone": null, "city": "Unaí", "person_kind": null, "document": null, "incomplete": true }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/contacts",
        auth: "Sessão · rebanho:write · perfil fazenda ou emporio · quem é só do Empório recebe 403",
        description:
          "Cadastra um contato. Só `name` é obrigatório: até o tipo é opcional (§4). Aceita, opcionais, `person_kind` (`pf` ou `pj`), `document` (CPF ou CNPJ, com ou sem máscara, gravado sem pontuação; o CNPJ aceita o formato alfanumérico da Receita e é gravado em maiúscula; exige `person_kind`), `state_registration`, `birth_date` (AAAA-MM-DD, só PF), `responsible_name` (só PJ), `address_*` (zip, street, number, complement, district, state; a cidade é `city`) e `delivery_*` (os mesmos mais `delivery_city`). Recusas 422 trazem o `field`; documento já usado no tenant (arquivados contam) devolve 409 `DUPLICATE_DOCUMENT` em `document`.",
        request: `{ "name": "Frigorífico Boa Carne", "type": "frigorifico", "city": "Paracatu", "person_kind": "pj", "document": "11.222.333/0001-81" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Frigorífico Boa Carne", "type": "frigorifico" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/contacts/:id",
        auth: "Sessão · rebanho:read · perfil fazenda ou emporio · quem é só do Empório recebe 403",
        description:
          "O contato (com todos os campos do cadastro PF/PJ e `incomplete`) mais o histórico dele: as negociações NÃO canceladas, da mais recente para a mais antiga (máx. 50). As canceladas ficam de fora porque o §17.10 mantém a linha no histórico da própria negociação, e aqui elas só inflariam a conta de quanto já se negociou com aquela pessoa.",
        response: `200
{ "data": { "id": "cl...", "name": "João da Ponte", "type": "fazendeiro", "archived": false, "negotiations": [{ "id": "cl...", "type": "venda_gado", "occurred_at": "2026-08-01T00:00:00.000Z", "amount": 15000 }] }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/contacts/:id",
        auth: "Sessão · rebanho:write · perfil fazenda ou emporio · quem é só do Empório recebe 403",
        description:
          "Edita o contato. Existe porque o contato criado pela conversa do WhatsApp nasce só com o nome dito (`findOrCreateContact`), e até esta rota não havia como acrescentar telefone, tipo ou município depois. Os campos são os mesmos do POST. `name`, `type`, `phone`, `city` e `notes` substituem tudo (ausente vira nulo); os campos do cadastro PF/PJ seguem outra regra: ausente no corpo mantém o valor guardado, `null` limpa. A conferência usa o registro mesclado (um `document` sem `person_kind` usa o tipo guardado; trocar o tipo zera `birth_date` ou `responsible_name` do outro). O Consumidor final não pode ser editado (422).",
        request: `{ "name": "João da Ponte", "type": "fazendeiro", "phone": "38999990000", "city": "Unaí" }`,
        response: `200
{ "data": { "id": "cl...", "name": "João da Ponte", "type": "fazendeiro", "phone": "38999990000", "city": "Unaí" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/contacts/:id/archive",
        auth: "Sessão · rebanho:write · perfil fazenda ou emporio · quem é só do Empório recebe 403",
        description:
          "Arquiva ou desarquiva, conforme `archived`. Nunca apaga, como em Fazenda e Pasto: apagar deixaria o histórico anônimo em silêncio, porque `Negotiation.contact_id` é `onDelete: SetNull`. Um `PATCH` com booleano em vez de `DELETE` porque `DELETE` cobriria só um dos dois sentidos e deixaria o desarquivamento sem porta. O arquivado some da listagem E deixa de ser reaproveitado pela conversa, então um negócio novo com o mesmo nome cria um contato novo.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "name": "João da Ponte" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/negotiations",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "Lista as negociações, da mais recente para a mais antiga. Canceladas aparecem por padrão (o §17.10 exige histórico completo); use `include_canceled=false` para ocultar. Filtros: type (os sete tipos, inclusive venda_leite), contact_id, property_id, since, until, situacao (confirmada, vencida, parcialmente_paga, paga, cancelada, sem_valor), limit (máx. 200), offset. A situação é derivada das contas e não gravada: com ela o período inteiro é calculado antes de paginar. Cada item já traz a SITUAÇÃO derivada e os totais do §15.",
        response: `200
{ "data": [{ "id": "cl...", "type": "venda_gado", "amount": 80000, "situacao": "paga", "totais": { "principal": 80000, "custos": 5500, "total": 85500, "liquido": 74500 } }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/negotiations",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Registra um negócio. UMA rota para `compra_gado`, `venda_gado`, `compra_produto` e `venda_produto`, com o tipo no corpo: são a mesma operação com o sinal invertido, e só muda o filho que o negócio cria (`HerdMovement` ou `StockMovement`). Nos tipos de produto, `itens` traz `product_id` em vez de `category_id`, e a quantidade aceita casa decimal quando a unidade permite (saca sim, ferramenta não). Tudo numa transação só: se a venda não tiver saldo, NADA é gravado, nem o envelope. `pago: true` gera lançamento já quitado; `pago: false` com `parcelas` gera uma conta a pagar/receber por parcela, e a soma delas precisa bater exatamente com `amount` (§14), senão devolve 422 `PARCELAS_NAO_FECHAM`. A prazo sem `parcelas`, `due_date` é obrigatória: sem ela, 422 `VENCIMENTO_OBRIGATORIO` no campo `due_date`. `custos` (frete, comissão, taxa) viram lançamentos de DESPESA próprios, para aparecerem no DRE. `payment_method` opcional (dinheiro, pix, transferencia, boleto, cheque, cartao, outro) vai para as contas principais, todas as parcelas, e para o pagamento quando já nasce pago. Em gado, `itens[].pasture_id` opcional é o pasto de destino na compra e de origem na venda.",
        request: `{ "type": "compra_gado", "property_id": "cl...", "itens": [{ "category_id": "bezerro_0_7", "quantity": 20 }], "amount": 60000, "contact_id": "cl...", "pago": false, "parcelas": [{ "due_date": "2026-03-10T00:00:00.000Z", "amount": 60000 }], "payment_method": "boleto" }`,
        response: `201
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/negotiations/:id",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "Detalhe do negócio, com os movimentos de rebanho e os lançamentos financeiros que ele gerou. Não existe PATCH: o §17.9 pede recálculo ao editar, e a decisão do módulo é que editar é CANCELAR e refazer, porque uma edição de valor teria que desfazer filhos que já podem ter virado dinheiro pago.",
        response: `200
{ "data": { "id": "cl...", "situacao": "parcialmente_paga", "movimentos": [{ "movement_type": "compra", "quantity": 20 }], "lancamentos": [{ "amount": 30000, "status": "paid", "negotiation_role": "principal" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/negotiations/:id/cancel",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Cancela a negociação: os movimentos de rebanho voltam e as contas EM ABERTO são canceladas. Não apaga nada, a linha continua no histórico. Devolve 422 `INSUFFICIENT_BALANCE` quando parte dos animais que entraram por esta negociação já saiu, dizendo quantos restam (§17.9). O que já foi PAGO segue o `dinheiro_pago`: `mantem` (padrão) deixa lançado, porque o dinheiro saiu de verdade; `devolvido` cria um lançamento de estorno com a data de hoje, sem apagar o original, para os dois meses fecharem certo; `engano` cancela o lançamento, porque aquele pagamento nunca existiu. `meta` traz `valor_recebido_mantido`, `valor_pago_mantido` e `valor_estornado`, separados porque numa venda o principal entrou e os custos sairam.",
        request: `{ "reason": "comprei errado", "dinheiro_pago": "devolvido" }`,
        response: `200
{ "data": { "id": "cl...", "situacao": "cancelada", "canceled_reason": "comprei errado" }, "meta": { "valor_recebido_mantido": 0, "valor_pago_mantido": 0, "valor_estornado": 60000 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/negotiations/events",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Abre a REMESSA para leilão, feira ou evento (§8). NÃO gera lançamento financeiro nenhum, e o corpo nem aceita valor: o §17.8 diz que o envio de animais para um evento não pode virar venda antes da confirmação. As cabeças saem da quantidade física da fazenda e continuam no rebanho do produtor, na situação `evento`. Cria três coisas numa transação só: a negociação (tipo `evento`, sem valor), a estadia filha com os campos do §8.1, e a movimentação `envio_evento` apontando para as duas. Sem saldo, NADA é gravado: devolve 422 `INSUFFICIENT_BALANCE` no campo `quantity`, e nem a negociação nem o contato do organizador ficam para trás.",
        request: `{ "property_id": "cl...", "category_id": "femea_36_mais", "quantity": 20, "event_name": "Leilão de Outubro", "event_type": "leilão", "organizer_name": "Leiloeira Central", "expected_end_at": "2026-10-20T00:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl...", "stay_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/negotiations/:id/close-event",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Encerra a remessa: quantos venderam, quantos voltaram e quantos seguiram para outro destino. A SOMA DOS TRÊS precisa ser igual ao que está na remessa, senão devolve 422 `DESTINOS_NAO_BATEM` no campo `quantity` e nada se move. O dinheiro só nasce AGORA: `amount` vira o valor da mesma negociação e o lançamento `principal` (com parcelas, quando houver, somando exatamente `amount`; a prazo sem parcelas, `due_date` é obrigatória, senão 422 `VENCIMENTO_OBRIGATORIO`), e `custos` (comissão da leiloeira, taxa do evento, frete) viram lançamentos de DESPESA próprios. Sem venda, custo com valor também precisa de `pago` ou `due_date` (422 `VENCIMENTO_OBRIGATORIO`). Venda sem valor é 422 `VENDA_SEM_VALOR` e valor sem venda é 422 `VALOR_SEM_VENDA`, os dois no campo `amount`. `outro_destino` fecha esta remessa e abre uma estadia NOVA do tipo escolhido, cujo id volta em `meta.nova_estadia_id`: nenhuma cabeça some, e nenhuma volta para a fazenda por engano.",
        request: `{ "vendidos": 12, "retornados": 8, "amount": 60000, "pago": true, "custos": [{ "descricao": "Comissão da leiloeira", "amount": 3000 }] }`,
        response: `200
{ "data": { "id": "cl...", "type": "evento", "amount": 60000, "situacao": "paga" }, "meta": { "nova_estadia_id": null, "encerrada": true } }`,
      },
      {
        method: "POST",
        path: "/api/v1/negotiations/barters",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Registra uma PERMUTA (§12): o produtor entrega uma coisa e recebe outra, com ou sem diferença em dinheiro. UMA chamada atualiza rebanho, estoque, máquinas e financeiro, que é o §12.6 (\"o produtor não deverá precisar criar manualmente uma venda e depois uma compra\"). Cada lado tem um `kind`: `animais` (vira `permuta_saida`/`permuta_entrada` no livro-razão, nunca `venda`/`compra`), `produtos` (idem no estoque), `maquina` (no lado entregue é o `machine_id` de uma máquina que já existe, que passa a `negociada`; no recebido são os campos de cadastro, e a máquina nasce ligada à permuta e SEM custo de aquisição, porque o que ela custou foi o gado) e `descricao` (serviço ou outro, que não tem área no Tibé e fica como texto). O VALOR da negociação é a `diferenca`, e só ela: `paguei` gera despesa, `recebi` gera receita, com parcelas quando houver (a soma tem que dar o valor, §14). A prazo sem parcelas, `due_date` é obrigatória (422 `VENCIMENTO_OBRIGATORIO`). Recusas: 422 `PERMUTA_INCOMPLETA` quando falta um dos lados (§12.3 os torna obrigatórios), 422 `PERMUTA_VAZIA` quando nada se move e não há dinheiro, 422 `MAQUINA_INDISPONIVEL` quando a máquina entregue já saiu, e 422 `INSUFFICIENT_BALANCE` ou `INSUFFICIENT_STOCK` sem saldo. Em qualquer recusa NADA é gravado, nem o envelope nem o contato.",
        request: `{ "property_id": "cl...", "entregue": { "kind": "animais", "category_id": "macho_36_mais", "quantity": 20 }, "recebido": { "kind": "maquina", "name": "Trator John Deere 6110", "type": "Trator" }, "diferenca": { "direcao": "paguei", "amount": 30000 }, "pago": true }`,
        response: `201
{ "data": { "id": "cl...", "machine_id": "cl..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Estoque de insumos (Módulo 31)",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/product-categories",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "As categorias de produto do §9.1. Semeia as 15 do documento no primeiro acesso do tenant e devolve a lista; `meta.seeded` diz quantas nasceram agora. Semear na leitura, e não na migração, trata tenant novo e antigo igual sem tocar em dado de produção. Só cria quando NÃO existe nenhuma: não ressuscita a que o produtor arquivou de propósito.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Sal mineral" }], "meta": { "seeded": 15 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/products",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "O catálogo com o SALDO de cada produto. O saldo nunca é coluna: é a soma das movimentações não canceladas, por produto e fazenda. `?property_id=` filtra o saldo, não o catálogo, então um produto sem movimentação naquela fazenda aparece com zero (e é isso que deixa lançar a primeira compra dele lá). `meta.units` traz as unidades do §10.5 (11, mais o fardo), cada uma dizendo se aceita quantidade quebrada.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Sal mineral 60 P", "unit": "saca", "saldo_total": 12.5, "minimum_stock": 10, "abaixo_do_minimo": false }], "meta": { "abaixo_do_minimo": 0 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/products",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Cadastra um produto (§9.1). `minimum_stock` nulo significa sem alerta para este produto. Nome duplicado devolve 409 `DUPLICATE_PRODUCT`: dois produtos com o mesmo nome dariam dois saldos para a mesma coisa, que é o que o estoque existe para evitar.",
        request: `{ "name": "Sal mineral 60 P", "category_id": "cl...", "unit": "saca", "minimum_stock": 10, "storage_location": "Galpão 1" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Sal mineral 60 P", "unit_label": "saca" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/stock/movements",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "Histórico de movimentações (§10.2). Canceladas aparecem, com `canceled_at` preenchido: o histórico mostra o que aconteceu, inclusive o que foi desfeito, e quem ignora as canceladas é a soma do saldo. Cada item traz `delta`, o quanto aquele movimento mexeu no saldo COM sinal. Filtros: product_id, property_id, movement_type, since, until, limit (máx. 200), offset.",
        response: `200
{ "data": [{ "id": "cl...", "movement_type": "utilizacao", "quantity": 2, "delta": -2, "product_name": "Sal mineral 60 P" }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/stock/movements",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Registra `utilizacao` (§10.3, saída sem dinheiro: aplicar vacina, dar sal ao gado), ou compra/venda avulsa quando o saldo entrou por fora. Compra e venda COM dinheiro entram por `/api/v1/negotiations`, que cria o lançamento financeiro junto. Saída acima do disponível devolve 422 `INSUFFICIENT_STOCK` com a mensagem literal do §10.7; a conferência e a escrita acontecem na mesma transação serializável, senão duas saídas simultâneas leriam o mesmo saldo e as duas passariam. Quantidade quebrada em unidade que não fraciona também é 422. `ajuste` NÃO entra aqui: tem rota própria.",
        request: `{ "product_id": "cl...", "property_id": "cl...", "movement_type": "utilizacao", "quantity": 2, "purpose": "sal para o lote do curral" }`,
        response: `201
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/stock/adjust",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Ajuste de estoque (§10.6). O corpo traz `corrected_balance`, o que EXISTE de verdade, contado pelo produtor: quem calcula a diferença é o sistema, porque pedir a diferença a quem está com o produto na mão é onde nasce o erro de sinal. Guarda saldo anterior, saldo corrigido e motivo, para depois dar para saber o que o produtor via na tela quando decidiu corrigir. Saldo igual ao atual devolve 422 `NO_CHANGE` em vez de gravar um movimento de zero.",
        request: `{ "product_id": "cl...", "property_id": "cl...", "corrected_balance": 8, "reason": "contagem do galpão" }`,
        response: `201
{ "data": { "id": "cl...", "diferenca": -1 }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Rebanho: livro-razão (Módulo 30)",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/herd/positions",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "Saldo do rebanho por posição, onde posição é `categoria x fazenda x pasto x situação x dono`. A quantidade é sempre a SOMA das movimentações não canceladas, nunca um campo gravado. Posição zerada não é devolvida. Filtros opcionais: category_id, property_id, pasture_id, situation, owner. O total do rebanho PRÓPRIO é a consulta com `?owner=proprio`, senão animais de terceiro entram na conta.",
        response: `200
{ "data": [{ "category_id": "femea_36_mais", "property_id": "cl...", "pasture_id": null, "situation": "presente", "owner": "proprio", "quantity": 45 }], "meta": { "total": 1, "total_quantity": 45 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/herd/movements",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "Histórico obrigatório do rebanho, da movimentação mais recente para a mais antiga. Movimentações canceladas APARECEM por padrão, marcadas com `canceled_at`: o registro cancelado precisa continuar identificado no histórico. Use `include_canceled=false` para ver só o que conta no saldo. Filtros: category_id, property_id, pasture_id, movement_type, since, until, limit (máx. 200), offset.",
        response: `200
{ "data": [{ "id": "cl...", "movement_type": "venda", "quantity": 8, "from": { "category_id": "femea_25_36", "property_id": "cl...", "pasture_id": null, "situation": "presente", "owner": "proprio" }, "to": null, "value": 28000, "occurred_at": "2026-08-05T00:00:00.000Z", "canceled_at": null, "recorded_by": { "id": "cl...", "name": "Zé" } }], "meta": { "total": 12 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/herd/movements",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Registra uma movimentação. UMA rota para os 9 tipos (`saldo_inicial`, `nascimento`, `compra`, `venda`, `morte`, `transferencia_pasto`, `transferencia_fazenda`, `mudanca_categoria`, `ajuste`), porque mudança de categoria não é caso especial: é um movimento com categorias diferentes nas duas pontas. Entrada exige só `to`, saída só `from`, transferência os dois, ajuste exatamente um. Devolve 422 `INSUFFICIENT_BALANCE` quando a origem não tem saldo. `compra` e `venda` com `value` geram lançamento financeiro; `nascimento` e `morte` nunca.",
        request: `{ "movement_type": "compra", "quantity": 10, "to": { "category_id": "femea_25_36", "property_id": "cl...", "pasture_id": null, "situation": "presente", "owner": "proprio" }, "value": 30000 }`,
        response: `201
{ "data": { "id": "cl...", "movement_type": "compra", "quantity": 10, "financial_entry_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/herd/movements/:id/cancel",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Cancela uma movimentação. Não apaga: marca a linha, que continua no histórico, e o saldo se recalcula sozinho. É POST em sub-rota (não DELETE) porque o recurso não é removido e a operação exige o motivo. Editar é cancelar e lançar de novo, por isso não existe PATCH. Devolve 422 `INSUFFICIENT_BALANCE` quando o cancelamento deixaria o destino negativo (comprou 10, vendeu 8, tentou cancelar a compra) e 422 `ALREADY_CANCELED` na segunda vez. O lançamento financeiro pendente é apagado; o pago ganha um estorno.",
        request: `{ "reason": "lançado errado" }`,
        response: `200
{ "data": { "id": "cl...", "canceled_at": "2026-08-05T12:00:00.000Z", "canceled_reason": "lançado errado" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/herd/stays",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description:
          "Estadias temporárias do rebanho (fase 2): pasto de terceiros, boitel, evento, animais de terceiros na fazenda e desaparecimento. `saldo_aberto` e `aberta` são DERIVADOS das movimentações que apontam para a estadia, nunca gravados: a estadia está aberta enquanto sobrar cabeça nela. Filtros: property_id, type, abertas=true.",
        response: `200
{ "data": [{ "id": "cl...", "type": "pasto_terceiro", "counterparty_name": "Sítio do João", "started_at": "2026-08-27T00:00:00.000Z", "charge_type": "por_mes", "charge_value": 1200, "saldo_aberto": 20, "aberta": true, "canceled_at": null }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/herd/stays",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Abre uma estadia e grava a movimentação de envio no mesmo passo. UMA rota para os 5 tipos, porque os cinco fluxos são o mesmo ciclo com validação diferente. O animal continua no rebanho próprio e sai da quantidade física da fazenda, salvo `terceiro_na_fazenda`, que é entrada de animal alheio e nunca soma ao rebanho. Com `charge_value` informado nasce UM lançamento: despesa em `pasto_terceiro` e `boitel`, receita em `terceiro_na_fazenda`, com o valor exato que o produtor informou (`charge_type` é informação do acordo, não entra em cálculo). Devolve 422 `INSUFFICIENT_BALANCE` com `field: quantity` quando não há saldo, e nada fica gravado pela metade.",
        request: `{ "type": "pasto_terceiro", "property_id": "cl...", "category_id": "femea_36_mais", "quantity": 20, "counterparty_name": "Sítio do João", "charge_type": "por_mes", "charge_value": 1200 }`,
        response: `201
{ "data": { "id": "cl...", "type": "pasto_terceiro", "quantity": 20, "financial_entry_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/herd/stays/:id/close",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Encerra a estadia, total ou parcialmente: a soma dos destinos pode ser MENOR que o que está na estadia (o resto continua nela), e maior devolve 422 `DESTINOS_NAO_BATEM` com `field: quantity`. Os destinos vêm como lista por tipo de movimento (`retorno_estadia`, `venda`, `morte`, `perda_confirmada`, `saida_terceiro`, `ajuste`), e cada tipo de estadia aceita só alguns (422 `ENCERRAMENTO_NAO_PERMITIDO`). Numa `venda`, cria a negociação de gado com `contact_id` ou `contact_name` opcionais, e `value` vira a receita: `pago: true` nasce quitada, e a prazo `due_date` é obrigatória, senão 422 `VENCIMENTO_OBRIGATORIO` no campo `due_date` e nada se move. Num `retorno_estadia`, `property_id` manda para outra fazenda, `confinement_site_id` abre lote novo noutro confinamento, e `evento` (`event_name`, `event_type`, `organizer_name`) abre a remessa para leilão ou feira. `ajuste` (confinamento e boitel) exige `reason`, e as cabeças saem do rebanho.",
        request: `{ "destinos": [{ "movement_type": "venda", "quantity": 12, "value": 60000, "contact_name": "Frigorífico Boa Carne", "pago": false, "due_date": "2026-11-10T12:00:00.000Z" }, { "movement_type": "retorno_estadia", "quantity": 8, "confinement_site_id": "cl..." }] }`,
        response: `200
{ "data": { "id": "cl...", "encerrada": true, "saldo_aberto": 0 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/herd/stays/:id/cancel",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Cancela a estadia inteira: as cabeças voltam para onde estavam e o lançamento pendente é apagado (o pago ganha estorno). Não apaga nada: a estadia e as movimentações continuam no histórico, marcadas. Devolve 422 `ESTADIA_JA_ENCERRADA` quando já houve encerramento, porque desfazer o que já foi vendido é decisão do produtor, e 422 `ESTADIA_JA_CANCELADA` na segunda vez.",
        request: `{ "reason": "lançado errado" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Confinamento (Módulo 30, fase 3)",
    note: "Confinamento próprio e Boitel reusam a mesma estadia do rebanho (HerdStay), fase 2 do Módulo 30: não é um segundo modelo de \"onde o animal está\". ConfinementSite é só o cadastro do local; abrir uma estadia deriva o tipo (confinamento ou boitel) do tipo do site, então um site próprio nunca vira estadia boitel.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/confinement/sites",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lista os confinamentos cadastrados (§5). Exclui arquivados por padrão; `?include_archived=true` inclui, `?type=proprio|boitel` filtra.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Confinamento Sede", "type": "proprio", "property_id": "cl...", "counterparty_name": null, "city": null, "capacity": 500, "notes": null, "archived": false, "archived_at": null }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/confinement/sites",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cadastra um confinamento (§5). `type: proprio` exige `property_id` de uma fazenda não arquivada; `type: boitel` exige `counterparty_name` (empresa ou proprietário). `capacity`, `city` e `notes` são opcionais.",
        request: `{ "name": "Confinamento Sede", "type": "proprio", "property_id": "cl...", "capacity": 500 }`,
        response: `201
{ "data": { "id": "cl...", "name": "Confinamento Sede", "type": "proprio", "property_id": "cl...", "archived": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/confinement/sites/:id/archive",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Arquiva o confinamento (não deleta, mesmo padrão de Property/Pasture). Idempotente: re-arquivar mantém o archived_at original.",
        response: `200
{ "data": { "id": "cl...", "archived": true, "archived_at": "2026-08-31T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/confinement/stays",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lotes de confinamento e Boitel (§9, §25 \"lotes ativos\"), com dias confinados e saldo aberto derivados, nunca gravados. Filtros: confinement_site_id, type (confinamento|boitel), abertas=true.",
        response: `200
{ "data": [{ "id": "cl...", "type": "confinamento", "confinement_site_id": "cl...", "property_id": "cl...", "started_at": "2026-08-21T00:00:00.000Z", "days_confined": 10, "quantity": 37, "aberta": true, "canceled_at": null }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/confinement/stays",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Abre uma estadia de confinamento (§6, §7), reusando `openStay` (fase 2). O `type` da estadia (confinamento ou boitel) é DERIVADO de `confinement_site_id`, não escolhido no corpo. Entrada não altera o total do rebanho (§27.1); os animais só saem da localização anterior. `charge_type`/`charge_value` gravam a cobrança informada, sem multiplicar por cabeça ou por dia.",
        request: `{ "confinement_site_id": "cl...", "category_id": "macho_25_36", "quantity": 37, "pasture_id": "cl...", "charge_type": "fechado", "charge_value": 4500 }`,
        response: `201
{ "data": { "id": "cl...", "type": "confinamento", "quantity": 37 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/confinement/stays/:id",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Resumo do lote (§8, §13, §14, §24): dias confinados, saldo atual, alimentação por produto (StockMovement com este stay_id) e custo financeiro acumulado (soma simples de FinancialEntry ligados, nunca estimativa).",
        response: `200
{ "data": { "id": "cl...", "type": "confinamento", "days_confined": 10, "quantity": 37, "aberta": true, "charge_type": "fechado", "charge_value": 4500, "feeding": [{ "product_id": "cl...", "product_name": "Ração", "unit": "kg", "quantity": 180 }], "financial_cost": 4500 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/confinement/stays/:id/feeding",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Registra alimentação (§10, §11, §12): cria um StockMovement de `utilizacao` vinculado à estadia, e o saldo do produto cai. `product_id` é OBRIGATÓRIO: sem ele a rota devolve 422 `PRODUCT_REQUIRED` no campo `product_id`, em vez de aceitar em silêncio sem gravar nada.",
        request: `{ "product_id": "cl...", "quantity": 180, "notes": "trato da manhã" }`,
        response: `201
{ "data": { "stay_id": "cl...", "registered_in_stock": true, "stock_movement_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/confinement/stays/:id/costs",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Custo avulso do lote (§13, §14): ração comprada, remédio, frete. Vira despesa no Financeiro ligada ao lote (`related_module: confinamento`), e entra no `financial_cost` do resumo. `pago: true` nasce quitada; a prazo, `due_date` é obrigatória, senão 422 `VENCIMENTO_OBRIGATORIO`.",
        request: `{ "category": "Ração", "amount": 3000, "pago": false, "due_date": "2026-10-10T12:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Leite (Módulo 32, fase 1)",
    note: "Dois contadores, e nenhum dos dois é gravado: as vacas em lactação são o dobramento dos registros de lactação (a partir do último `definir`), e os litros de um período são a soma dos registros de produção. A área NÃO escreve no livro-razão do rebanho: \"em lactação\" é uma condição, não uma categoria, e entrar ou sair da lactação não altera o total do rebanho. Fases 2 (tanque, ponto de coleta, leite de terceiros) e 3 (venda, comprador, fechamento) ainda não existem.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/milk/groups",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lista os lotes leiteiros (§6): agrupamento organizacional (\"vacas em maior produção\", \"recém-paridas\"), que NÃO conta cabeça e não aparece em soma nenhuma do Rebanho. Exclui arquivados por padrão; `?include_archived=true` inclui, `?property_id=` filtra.",
        response: `200
{ "data": [{ "id": "cl...", "property_id": "cl...", "name": "Recém-paridas", "notes": null, "archived": false, "archived_at": null }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/groups",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cadastra um lote leiteiro (§6). Devolve 422 `DUPLICATE_GROUP` quando já existe lote ativo com o mesmo nome na fazenda: dois \"Recém-paridas\" na lista tornariam a escolha um chute.",
        request: `{ "property_id": "cl...", "name": "Recém-paridas" }`,
        response: `201
{ "data": { "id": "cl...", "property_id": "cl...", "name": "Recém-paridas", "archived": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/milk/groups/:id/archive",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Arquiva ou desarquiva o lote. Aceita `{ \"archived\": false }` para desarquivar, diferente do confinamento: o lote leiteiro muda de estação, e cadastrar de novo perderia o histórico que aponta para o antigo.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "archived": true, "archived_at": "2026-09-02T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/milk/lactation",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Histórico dos registros de lactação (§4, §7), do mais novo para o mais velho. Filtros: `property_id`, `group_id`, `de`, `ate` (AAAA-MM-DD), `limit`. A contagem vigente vem em `meta.vacas_em_lactacao`, e não como recurso próprio, porque ela é o dobramento das linhas listadas, não uma linha guardada. Sem `property_id` ela vem `null`: a contagem só existe por fazenda.",
        response: `200
{ "data": [{ "id": "cl...", "property_id": "cl...", "type": "entrada", "quantity": 4, "recorded_at": "2026-09-02T12:00:00.000Z", "pasture_id": null, "group_id": null, "notes": null, "cancelled": false, "cancelled_at": null }], "meta": { "total": 1, "vacas_em_lactacao": 36 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/lactation",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Registra lactação: `definir` fixa o valor absoluto (\"estou com 32 vacas dando leite\"), `entrada` soma (\"entraram mais 4\"), `saida` subtrai (\"sequei 3\"). Uma `saida` maior que a contagem devolve 422 `SALDO_INSUFICIENTE` no campo `quantity`, e a conferência vale para a data do registro E para todas as seguintes: saída retroativa que deixa o presente negativo é o mesmo erro, só mais difícil de ver. `quantity: 0` só é aceito em `definir`, que é a afirmação legítima \"não tenho mais nenhuma\".",
        request: `{ "property_id": "cl...", "type": "entrada", "quantity": 4, "recorded_at": "2026-09-02" }`,
        response: `201
{ "data": { "id": "cl...", "type": "entrada", "quantity": 4 }, "meta": { "vacas_em_lactacao": 36 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/lactation/:id/cancel",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cancela um registro de lactação: ele sai do dobramento e FICA na lista, marcado (§37.11). Devolve 422 `JA_CANCELADO` na segunda vez.",
        response: `200
{ "data": { "id": "cl...", "cancelled": true }, "meta": { "vacas_em_lactacao": 32 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/milk/production",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lista registros de produção (§8, §11). Filtros: `property_id`, `group_id`, `de`, `ate` (AAAA-MM-DD), `limit`. `meta.total_litros` soma só os não cancelados.",
        response: `200
{ "data": [{ "id": "cl...", "property_id": "cl...", "liters": 300, "shift": "manha", "recorded_at": "2026-09-02T12:00:00.000Z", "group_id": null, "notes": null, "cancelled": false, "cancelled_at": null }], "meta": { "total": 1, "total_litros": 300 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/production",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Registra produção (§8, §9). Duas formas alternativas: `dia` (o dia inteiro num número só) OU `manha`/`tarde`/`noite`. Mandar as duas devolve 422 `FORMAS_MISTURADAS`, porque o §9 as apresenta como alternativas e somá-las faria 500 mais 300 virar 800 em silêncio. Devolve SEMPRE uma lista: cada turno é uma linha, e o total do dia é a soma delas, nunca um campo. `vacas_em_lactacao` é o atalho do §8: não vira campo do registro, e sim um `definir` de lactação na mesma data, na mesma transação.",
        request: `{ "property_id": "cl...", "manha": 300, "tarde": 180, "recorded_at": "2026-09-02", "vacas_em_lactacao": 32 }`,
        response: `201
{ "data": [{ "id": "cl...", "liters": 300, "shift": "manha" }, { "id": "cl...", "liters": 180, "shift": "tarde" }], "meta": { "total_litros": 480 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/production/:id/cancel",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cancela um registro de produção: sai das somas e continua na lista, marcado (§37.11). Devolve 422 `JA_CANCELADO` na segunda vez.",
        response: `200
{ "data": { "id": "cl...", "cancelled": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/milk/summary",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "O painel do §34 e as seis janelas do §11 (hoje, ontem, últimos 7 dias, este mês, mês anterior, ano). `property_id` é obrigatório: a contagem de vacas e a média por vaca só existem por fazenda, e sem ele devolve 422 `FAZENDA_OBRIGATORIA`. `media_por_vaca` é litros por vaca/dia, com os dias sem contagem conhecida fora dos DOIS lados da divisão, e vem `null` quando nenhum dia da janela tem contagem: zero afirmaria uma produtividade que ninguém mediu. \"Semana\" são sete dias corridos, e as janelas em curso terminam hoje, não no fim do mês.",
        response: `200
{ "data": { "property_id": "cl...", "hoje": { "dia": "2026-09-02", "vacas_em_lactacao": 32, "litros": 480, "media_por_vaca": 15 }, "periodos": [{ "chave": "hoje", "rotulo": "Hoje", "de": "2026-09-02", "ate": "2026-09-02", "litros": 480, "dias": 1, "dias_com_registro": 1, "media_diaria": 480, "media_por_vaca": 15, "dias_com_contagem": 1 }] }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/milk/sites",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Tanques próprios e pontos de coleta de terceiros (§13 e §16). `liters` é o volume FÍSICO de cada local, ou seja, a soma de TODOS os donos (§20): é o número que responde \"cabe mais leite?\", e por isso ignora de quem é o leite. `acima_da_capacidade` avisa quando o físico passou da capacidade informada, que NÃO é limite: o §13 a chama de informação, e recusar por causa dela inventaria uma regra. Filtros: `type=proprio|terceiro`, `include_archived=true`.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Tanque Principal", "type": "proprio", "property_id": "cl...", "counterparty_name": null, "capacity": 2000, "liters": 950, "acima_da_capacidade": false, "archived": false }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/sites",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cadastra tanque ou ponto de coleta (§13, §16). `type: proprio` exige `property_id` de fazenda não arquivada; `type: terceiro` exige `counterparty_name` (de quem é o ponto). `capacity`, `city` e `notes` são opcionais.",
        request: `{ "name": "Tanque Principal", "type": "proprio", "property_id": "cl...", "capacity": 2000 }`,
        response: `201
{ "data": { "id": "cl...", "name": "Tanque Principal", "type": "proprio", "liters": 0, "archived": false }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/milk/sites/:id/archive",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Arquiva ou desarquiva o local. NÃO exige saldo zero: tanque desativado com leite dentro é situação real, e recusar obrigaria a inventar uma retirada. O arquivamento tira o local dos destinos novos; o saldo continua aparecendo até a baixa de verdade.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "archived": true, "archived_at": "2026-09-02T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/milk/storage",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "O painel de armazenamento do §34: `posicoes` é o saldo por `local x dono` (o §20 na íntegra: dono `null` é o leite próprio), `resumo` traz próprio em tanque, próprio em ponto de coleta, de terceiros e o físico total, e `movimentos` são as últimas linhas do livro-razão. Filtros: `site_id`, `limit`. Posição com saldo zero NÃO aparece: oferecer um dono sem leite seria convidar a um lançamento que a rota recusa.",
        response: `200
{ "data": { "posicoes": [{ "site_id": "cl...", "owner_id": null, "liters": 400 }, { "site_id": "cl...", "owner_id": "cl...", "liters": 300 }], "resumo": { "proprio_em_tanque": 400, "proprio_em_ponto_de_coleta": 600, "de_terceiros": 550, "fisico_total": 1550 }, "movimentos": [] }, "meta": { "total_posicoes": 2 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/storage",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "As quatro conversas do §14 ao §21, escolhidas pelo campo `gesto`, com união discriminada (cada gesto tem seus obrigatórios). `armazenar` (§14): a produção entra num tanque PRÓPRIO, e não é venda (§37.5). `transferir` (§16): leite nosso sai do tanque para um ponto de coleta de TERCEIROS e continua nosso; **não gera receita** (§17 literal). `receber` (§19): leite de um `owner_id` entra no nosso tanque, aumenta o volume físico e NÃO aumenta a produção própria. `retirar` (§15 e §21): a composição por dono é INFORMADA, nunca rateada, e grava uma linha por dono, tudo ou nada. Origem sem saldo devolve 422 `SALDO_INSUFICIENTE` no campo `liters`; dono repetido na retirada devolve 422 `DONO_REPETIDO`. ⚠️ `destination: \"venda\"` NÃO gera dinheiro nesta fase: o §37.8 é cumprido na fase 3, quando a venda existir como negócio.",
        request: `{ "gesto": "armazenar", "site_id": "cl...", "liters": 480 }

// entrega em ponto de coleta (§16)
{ "gesto": "transferir", "from_site_id": "cl...", "to_site_id": "cl...", "liters": 600 }

// leite de terceiro (§19)
{ "gesto": "receber", "site_id": "cl...", "owner_id": "cl...", "liters": 300 }

// retirada com composição (§21)
{ "gesto": "retirar", "site_id": "cl...", "destination": "laticinio", "itens": [{ "owner_id": null, "liters": 400 }, { "owner_id": "cl...", "liters": 300 }] }`,
        response: `201
{ "data": { "id": "cl...", "movement_type": "entrada_producao", "liters": 480 }, "meta": {} }

// a retirada devolve uma LISTA, uma linha por dono
{ "data": [{ "id": "cl...", "liters": 400 }, { "id": "cl...", "liters": 300 }], "meta": { "total_litros": 700 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/storage/:id/cancel",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cancela uma movimentação: sai dos saldos e fica no histórico, marcada (§37.11). Cancelar uma ENTRADA pode deixar saldo negativo quando o leite já saiu, e isso é aceito: recusar prenderia o produtor a um registro errado. ⚠️ A retirada do §21 grava uma linha POR DONO, então cancelar uma desfaz a baixa daquele dono, não a retirada inteira.",
        response: `200
{ "data": { "id": "cl...", "canceled": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/milk/charges",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "As cobranças por funcionar como ponto de coleta (§22). Filtros: `owner_id`, `limit`. `meta.total_valor` soma só as não canceladas.",
        response: `200
{ "data": [{ "id": "cl...", "owner_id": "cl...", "type": "por_litro", "amount": 250, "period_label": "agosto/2026", "financial_entry_id": "cl...", "canceled": false }], "meta": { "total": 1, "total_valor": 250 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/charges",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Registra a receita do §22, com uma das seis formas de cobrança. O valor é o que o produtor DIGITOU, nunca calculado, mesmo em `por_litro`: o §22 dá o exemplo de R$ 0,05 sobre 5.000 litros mas não diz sobre qual PERÍODO somar, e isso só aparece no §28 (fase 3). Alimenta o Financeiro por `createLinkedEntry` com `related_module: \"leite\"`, e nasce PAGA: o §22 fala de cobrar pelo serviço prestado, não de faturar a prazo.",
        request: `{ "owner_id": "cl...", "type": "por_litro", "amount": 250, "period_label": "agosto/2026" }`,
        response: `201
{ "data": { "id": "cl...", "amount": 250, "financial_entry_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/charges/:id/cancel",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cancela a cobrança E o lançamento financeiro que ela gerou, os dois juntos. Foi exatamente aqui que o confinamento errou em 31/08, deixando a conta viva depois do cancelamento. O lançamento vira `cancelled` em vez de ser apagado, porque o DRE do mês em que ele existiu precisa continuar contando a história como ela aconteceu.",
        response: `200
{ "data": { "id": "cl...", "canceled": true, "financial_entry_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/sales",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "A venda avulsa de leite (§23 a §27). **Vender JÁ RETIRA o leite**: os litros saem do local e a venda nasce na mesma transação, porque é assim que o produtor fala e o §23 lista a quantidade vendida como obrigatória. Vende sempre o leite PRÓPRIO: vender o de terceiro guardado no seu tanque seria vender o que não é seu (§19). O §25 aceita `amount` OU `price_per_liter`, nunca os dois (422 `VALOR_DUPLICADO`), e grava sempre o total, com o preço por litro derivado na leitura. A venda vira uma `Negotiation` de tipo `venda_leite` e herda parcelas (§27), custos adicionais (o desconto do laticínio) e estorno. Sem saldo próprio no local, 422 `SALDO_INSUFICIENTE` no campo `liters`. ⚠️ **Cancelar NÃO tem rota aqui**: é `POST /api/v1/negotiations/:id/cancel`, que passou a desfazer o leite junto.",
        request: `{ "site_id": "cl...", "property_id": "cl...", "liters": 500, "price_per_liter": 2.40, "buyer_id": "cl...", "pago": true }

// a prazo (§27), com parcelas
{ "site_id": "cl...", "property_id": "cl...", "liters": 1000, "amount": 2400, "parcelas": [{ "due_date": "2026-10-10", "amount": 1200 }, { "due_date": "2026-11-10", "amount": 1200 }] }`,
        response: `201
{ "data": { "negotiation_id": "cl...", "liters": 500, "amount": 1200, "price_per_liter": 2.4 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/milk/sales/close",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "O fechamento por período (§28 e §29). **Não move leite**: cobra o que já saiu. Soma as retiradas daquele `buyer_id` no período que ainda não foram liquidadas, aplica o preço e cria a venda. Cada entrega recebe o `negotiation_id` do fechamento, e é isso que impede cobrar o mesmo leite duas vezes: a segunda chamada não encontra nada em aberto e devolve 422 `SEM_ENTREGAS`. A prazo (`pago` falso, sem `parcelas`), `due_date` é obrigatória: sem ela, 422 `VENCIMENTO_OBRIGATORIO`. O exemplo do §29 sai daqui: 15 dias, 7.200 litros a R$ 2,35, R$ 16.920,00 em Contas a Receber.",
        request: `{ "buyer_id": "cl...", "property_id": "cl...", "de": "2026-09-01", "ate": "2026-09-15", "price_per_liter": 2.35, "due_date": "2026-09-25", "period_label": "1a quinzena de setembro" }`,
        response: `201
{ "data": { "negotiation_id": "cl...", "liters": 7200, "amount": 16920, "price_per_liter": 2.35, "entregas": 15 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/milk/sales/pending",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "As entregas que saíram para um comprador e ainda NÃO foram cobradas (§28), agrupadas por comprador. \"Não cobradas\" é `negotiation_id: null` na movimentação, e a marca é posta no fechamento: por isso a lista some sozinha depois que o período fecha. Filtros: `buyer_id`, `de`, `ate` (AAAA-MM-DD).",
        response: `200
{ "data": [{ "buyer_id": "cl...", "liters": 1380, "entregas": 3, "primeira": "2026-09-01T15:00:00.000Z", "ultima": "2026-09-03T15:00:00.000Z" }], "meta": { "total": 1, "total_litros": 1380 } }`,
      },
    ],
  },
  {
    title: "Rebanho: Animais",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/animals",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Lista o rebanho. Filtros: property_id, category_id, breed, q (busca por brinco). O filtro `status` deixou de existir com o modelo único (2026-08-04): `quantity` diz o que resta, e a pergunta real passou a ser por categoria.",
        response: `200
{ "data": [{ "id": "cl...", "category_id": "cl...", "category_name": "Bezerro", "quantity": 20, "ear_tag": null, "breed": "Nelore", "sex": null, "average_weight": 180.5, "property_name": "Sede", "last_vaccination_at": "2026-05-01T00:00:00.000Z" }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/animals",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cadastra rebanho. `category_id`, `property_id` e `quantity` são obrigatórios; `ear_tag` é OPCIONAL, só para quem trabalha com brinco. Brinco identifica UMA cabeça: enviar `ear_tag` com `quantity` diferente de 1 devolve 422 (EAR_TAG_REQUIRES_SINGLE). O brinco é único por tenant apenas quando preenchido (índice parcial): duplicar devolve 409.",
        request: `{ "category_id": "cl...", "property_id": "cl...", "quantity": 20, "breed": "Nelore", "initial_weight": 180.5 }

// com brinco (uma cabeça identificada)
{ "category_id": "cl...", "property_id": "cl...", "quantity": 1, "ear_tag": "1234", "breed": "Nelore", "sex": "male" }`,
        response: `201
{ "data": { "id": "cl...", "category_id": "cl...", "quantity": 20, "ear_tag": null, "average_weight": 180.5 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/animals/:id",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Detalhe do animal.",
        response: `200
{ "data": { "id": "cl...", "ear_tag": "1234", "quantity": 1, "breed": "Nelore", "property_name": "Sede", "average_weight": 380.5 } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/animals/:id",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Edita dados cadastrais. Valida nova propriedade e unicidade de brinco, se alterados.",
        request: `{ "breed": "Nelore PO" }`,
        response: `200
{ "data": { "id": "cl...", "breed": "Nelore PO" } }`,
      },
      {
        method: "GET",
        path: "/api/v1/animals/:id/weight-logs",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Histórico de pesagens, ordenado por data, com GMD (ganho médio diário) calculado.",
        response: `200
{ "data": [{ "id": "cl...", "weight": 380.5, "measured_at": "..." }], "meta": { "gmd": 0.62, "current_weight": 380.5 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/animals/:id/weight-logs",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Registra pesagem. Atualiza current_weight do animal e recalcula o GMD.",
        request: `{ "weight": 380.5, "measured_at": "2026-07-01T00:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl...", "weight": 380.5 }, "meta": { "current_weight": 380.5, "gmd": 0.62 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/animals/:id/vaccinations",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Histórico de vacinação do animal.",
        response: `200
{ "data": [{ "id": "cl...", "vaccine_name": "Aftosa", "applied_at": "...", "next_due_at": "..." }], "meta": { "count": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/animals/:id/vaccinations",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Registra aplicação. next_due_at = applied_at + intervalo (da vacina ou customizado). cost, se informado, gera FinancialEntry de despesa.",
        request: `{ "vaccine_id": "cl...", "applied_at": "2026-07-01T00:00:00.000Z", "cost": 12.5 }`,
        response: `201
{ "data": { "id": "cl...", "applied_at": "...", "next_due_at": "..." } }`,
      },
      {
        method: "GET",
        path: "/api/v1/animals/:id/movements",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Histórico de movimentações do animal.",
        response: `200
{ "data": [{ "id": "cl...", "movement_type": "sale", "value": 4500, "occurred_at": "..." }], "meta": { "count": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/animals/:id/movements",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Registra compra, venda, transferência ou morte. Venda/morte atualizam status; transferência atualiza property_id; value gera FinancialEntry (receita na venda, despesa na compra).",
        request: `{ "movement_type": "sale", "value": 4500, "occurred_at": "2026-07-05T00:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl...", "movement_type": "sale", "value": 4500 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/animals/:id/cost-summary",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Soma as despesas (FinancialEntry) vinculadas ao animal e calcula o custo médio mensal desde a entrada na propriedade (data de compra, ou cadastro se não houver).",
        response: `200
{ "data": { "animal_id": "cl...", "total_cost": 245.0, "monthly_avg_cost": 40.83, "since": "...", "months": 6.0 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/vaccines",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Catálogo de vacinas do tenant.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Aftosa", "default_interval_days": 180 }], "meta": { "total": 4 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/vaccines",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description: "Cria vacina personalizada no catálogo do tenant.",
        request: `{ "name": "Raiva bovina", "default_interval_days": 365 }`,
        response: `201
{ "data": { "id": "cl...", "name": "Raiva bovina", "default_interval_days": 365 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/vaccinations/upcoming",
        auth: "Sessão · rebanho:read · perfil fazenda",
        description: "Vacinações vencendo nos próximos 15 dias. Alimenta o card do dashboard e o job de alertas.",
        response: `200
{ "data": [{ "animal_id": "cl...", "ear_tag": "1234", "vaccine_name": "Aftosa", "next_due_at": "...", "days_remaining": 6 }] }`,
      },
    ],
  },
  {
    title: "Máquinas e equipamentos",
    note: "Módulo 26. Sem exclusão: mudar status é o único jeito de \"remover\" uma máquina da operação ativa.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/machines",
        auth: "Sessão · maquinas:read · perfil fazenda",
        description: "Lista as máquinas do tenant.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Trator 1", "type": "trator", "status": "active", "next_maintenance_at": null, "...": "..." }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/machines",
        auth: "Sessão · maquinas:write · perfil fazenda",
        description: "Cadastra uma máquina. Com `acquisition_cost`, gera despesa automática vinculada.",
        request: `{ "property_id": "cl...", "name": "Trator 1", "type": "trator", "brand": "Massey Ferguson", "acquisition_cost": 180000 }`,
        response: `201
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/machines/:id",
        auth: "Sessão · maquinas:read · perfil fazenda",
        description: "Detalhe da máquina, incluindo o histórico de manutenções.",
        response: `200
{ "data": { "id": "cl...", "name": "Trator 1", "maintenances": [{ "id": "cl...", "description": "Troca de óleo", "...": "..." }], "...": "..." }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/machines/:id",
        auth: "Sessão · maquinas:write · perfil fazenda",
        description: "Edita dados cadastrais ou muda o status (active, maintenance, sold, inactive).",
        request: `{ "status": "maintenance" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/machines/:id/maintenances",
        auth: "Sessão · maquinas:write · perfil fazenda",
        description: "Registra uma manutenção. Com `cost`, gera despesa automática vinculada à manutenção (não à máquina). Com `next_due_at`, substitui a previsão anterior de `next_maintenance_at` e alimenta o alerta `maintenance_due` (janela de 15 dias).",
        request: `{ "description": "Troca de óleo e filtros", "cost": 450, "next_due_at": "2026-11-01T00:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/machines/:id/services",
        auth: "Sessão · maquinas:read · perfil fazenda",
        description:
          "O histórico de serviços PRESTADOS com esta máquina (§32 do documento de Máquinas): quantos serviços, quanto foi faturado e a lista de cada um com cliente e quantidade. ⚠️ `quantidade_por_unidade` é um MAPA, nunca um número só: um trator que fez 12 horas de gradagem e 25 hectares de roçada não trabalhou 37 de nada. Serviços cancelados ficam de fora. Guard `maquinas`, e não `servicos`: quem pode ver a máquina pode ver o que ela fez.",
        response: `200
{ "data": { "machine_id": "cl...", "servicos": 2, "quantidade_por_unidade": { "hora": 12, "hectare": 25 }, "faturado": 6300, "linhas": [{ "description": "Gradagem", "quantidade": 12, "pricing": "hora", "contact_name": "Cliente João", "total": 1800 }] }, "meta": { "total": 2 } }`,
      },
    ],
  },
  {
    title: "Mão de Obra (Módulo 33, fase 1)",
    note: "O trabalhador fixo e o dinheiro dele. NÃO é folha de pagamento: os §35 e §41 do documento do cliente excluem eSocial, FGTS, INSS, férias, 13º, rescisão e ponto. Nenhum valor pago ou devido é gravado no trabalhador: tudo é `FinancialEntry` com `related_module: mao_de_obra` e `related_id` do trabalhador, o que faz conta a pagar, alerta de vencimento e DRE funcionarem sem nada novo. ⚠️ Permissão PRÓPRIA, mais fechada que a do financeiro: só OWNER e ADMIN, porque isto guarda salário.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/workers",
        auth: "Sessão · mao_de_obra:read · perfil fazenda",
        description:
          "Lista a equipe (§38, \"Minha equipe\"), com o PRÓXIMO PAGAMENTO já junto de cada um. Filtros: `status` (ativo/inativo) e `property_id`. O `meta` traz `funcoes_sugeridas`, as dez funções do §6 que a tela oferece; a função em si é texto livre, porque a lista do documento termina em \"Outro\".",
        response: `200
{ "data": [{ "id": "cl...", "name": "João", "role": "Vaqueiro", "type": "fixo", "status": "ativo", "pay_frequency": "mensal", "pay_amount": 2500, "pay_day": 5, "proximo_pagamento": { "id": "cl...", "amount": 2500, "due_date": "2026-10-05T12:00:00.000Z" } }], "meta": { "total": 1, "funcoes_sugeridas": ["Vaqueiro", "..."] } }`,
      },
      {
        method: "POST",
        path: "/api/v1/workers",
        auth: "Sessão · mao_de_obra:write · perfil fazenda",
        description:
          "Cadastra um trabalhador (§5). No `fixo`, `pay_frequency` e `pay_amount` são obrigatórios e o cadastro JÁ CRIA a primeira previsão de pagamento (uma `FinancialEntry` pendente, §7 e §40.2). No `eventual` não: quem paga o diarista é a diária do §13, e frequência e valor nem são gravados.",
        request: `{ "name": "João", "role": "Vaqueiro", "type": "fixo", "pay_frequency": "mensal", "pay_amount": 2500, "pay_day": 5 }`,
        response: `201
{ "data": { "id": "cl...", "name": "João", "proximo_pagamento": { "amount": 2500, "due_date": "2026-09-05T12:00:00.000Z" } }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/workers/:id",
        auth: "Sessão · mao_de_obra:read · perfil fazenda",
        description:
          "O trabalhador e o histórico dele (§37): pagamentos, adiantamentos, gratificações e benefícios, pagos e pendentes. Quem separa um do outro é `kind` (`worker_entry_kind`), não a categoria, que é texto que o produtor renomeia no painel.",
        response: `200
{ "data": { "id": "cl...", "name": "João", "entries": [{ "id": "cl...", "kind": "adiantamento", "amount": 500, "status": "paid", "paid_at": "2026-09-02T00:00:00.000Z" }] }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/workers/:id",
        auth: "Sessão · mao_de_obra:write · perfil fazenda",
        description:
          "Edita o cadastro, ou muda a situação (§39). `{ \"status\": \"inativo\" }` sozinho muda só ela, e NÃO é inócuo: inativar apaga as previsões PENDENTES (um trabalhador que saiu não pode gerar conta a pagar nos meses seguintes) e preserva as pagas, que o §40.8 exige no histórico. Reativar recria a previsão, uma só.",
        request: `{ "pay_amount": 2800 }`,
        response: `200
{ "data": { "id": "cl...", "pay_amount": 2800 }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/workers/:id/payments",
        auth: "Sessão · mao_de_obra:write · perfil fazenda",
        description:
          "Registra dinheiro pago, com `kind` escolhendo o gesto. ⚠️ `pagamento` é o único que NÃO cria lançamento novo: ele QUITA a previsão pendente e faz a PRÓXIMA nascer, ancorada no vencimento da que foi paga (não na data em que o dinheiro saiu, senão pagar adiantado repetiria o mesmo mês e pagar atrasado pularia um). Sem previsão pendente ele devolve 404 em vez de inventar um valor, porque o §40.3 diz que o sistema prevê e o produtor confirma. `amount` opcional sobrescreve o previsto. Os outros três (`adiantamento`, `gratificacao`, `beneficio`, `outro`) criam lançamento já pago e NÃO abatem da previsão do mês: o §9 pede o adiantamento mostrado separado.",
        request: `{ "kind": "adiantamento", "amount": 500 }`,
        response: `201
{ "data": { "id": "cl...", "amount": 500 }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Serviços contratados e prestados (Módulos 33 e 34)",
    note: "As duas direções na mesma tabela: o serviço que a fazenda CONTRATA de terceiro (a diária do §13, o empreito do §15, o serviço por unidade do §16) e o que ela PRESTA com máquina própria (`direction: prestado`), que gera RECEITA em vez de despesa. ⚠️ Permissão `servicos`, OPERACIONAL e diferente da de `mao_de_obra`: OPERADOR registra serviço e continua sem enxergar salário. Nenhum saldo é gravado: o total combinado é derivado dos logs, o pago e o restante são somas de `FinancialEntry`, e os três podem divergir se o produtor editar um lançamento em `/financeiro`, que é onde o dinheiro de verdade mora. Manutenção de máquina NÃO entra aqui: é `MachineMaintenance`, na ficha da própria máquina.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/service-jobs",
        auth: "Sessão · servicos:read · perfil fazenda",
        description:
          "Lista os serviços, do mais recente para o mais antigo, cada um já com os quatro números do §22 (quantidade trabalhada, total combinado, pago, restante). Cancelados ficam de fora por padrão; use `incluir_cancelados=true`. Filtros: `status`, `property_id`, `contact_id`. O `meta` traz `servicos_sugeridos`, os 19 do §20 que a tela oferece; a descrição em si é texto livre.",
        response: `200
{ "data": [{ "id": "cl...", "description": "Reforma de cerca", "pricing": "dia", "unit_price": 150, "worker_count": 3, "quantidade": 4, "total": 1800, "pago": 0, "restante": 1800, "contact_name": "Turma da cerca" }], "meta": { "total": 1, "servicos_sugeridos": ["Construção de cerca", "..."] } }`,
      },
      {
        method: "POST",
        path: "/api/v1/service-jobs",
        auth: "Sessão · servicos:write · perfil fazenda",
        description:
          "Registra um serviço. `direction` ausente vale `contratado`. `pricing: fechado` exige `agreed_amount` e ignora quantidade (é o empreito do §15); qualquer outra forma exige `unit_price`, e `quantity` vira o primeiro lançamento de quantidade. `worker_count` multiplica o VALOR e nunca a quantidade: o §14 diz que 3 homens por 4 dias são 12 diárias, mas o serviço durou 4 dias. `contact_name` sem `contact_id` cria o contato pelo nome dito. `pago: true` gera lançamento já quitado; sem ele nasce uma conta pelo total (a pagar no contratado, a RECEBER no prestado). ⚠️ `pago: true` com `due_date` é recusado: o §21 lista à vista e futuro como caminhos diferentes. ⚠️ No `prestado`, `machine_id` e o cliente são obrigatórios (§17); no `contratado`, `machine_id` é RECUSADO, apontando para Máquinas, porque manutenção e máquina de terceiro são `MachineMaintenance`. Os campos `client_location`, `implement`, `operator_worker_id` e `operator_note` são do prestado. O status vem da DATA: no futuro nasce `agendado` e entra na agenda do §39; no passado nasce `concluido`.",
        request: `{ "property_id": "cl...", "occurred_at": "2026-09-01T12:00:00.000Z", "description": "Reforma de cerca", "pricing": "dia", "unit_price": 150, "quantity": 4, "worker_count": 3, "contact_name": "Turma da cerca" }`,
        response: `201
{ "data": { "id": "cl...", "quantidade": 4, "total": 1800, "restante": 1800 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/service-jobs/:id",
        auth: "Sessão · servicos:read · perfil fazenda",
        description:
          "O serviço, os lançamentos de quantidade (`logs`) e os lançamentos financeiros (`entries`). É o que a tela do §22 usa para mostrar valor total, valor já pago, valor restante e próximo vencimento.",
        response: `200
{ "data": { "id": "cl...", "total": 10000, "pago": 3000, "restante": 7000, "logs": [], "entries": [{ "amount": 3000, "status": "paid" }, { "amount": 7000, "status": "pending" }] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/service-jobs/:id/payments",
        auth: "Sessão · servicos:write · perfil fazenda",
        description:
          "Registra um pagamento, ou um RECEBIMENTO se o serviço for `prestado` (§21, §22, §26, §27). Cria um lançamento quitado e ENCOLHE a conta em aberto; quando ela zera, é apagada, porque conta de R$ 0,00 seria ruído no Financeiro. ⚠️ O sinal do lançamento vem da direção DO SERVIÇO, nunca do corpo: um recebimento gravado como despesa mostraria \"recebido R$ 3.000\" na tela e uma despesa de R$ 3.000 no DRE, com o saldo batendo. ⚠️ Pagar mais que o restante devolve 422 no campo `amount` dizendo quanto falta: sem essa recusa, um dedo pesado transforma R$ 700 em R$ 7.000 e os R$ 6.300 a mais viram lançamento fantasma. Serviço já quitado ou cancelado devolve 409.",
        request: `{ "amount": 3000 }`,
        response: `201
{ "data": { "pago": 3000, "restante": 7000 }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/service-jobs/:id",
        auth: "Sessão · servicos:write · perfil fazenda",
        description:
          "CANCELA o serviço, não apaga. Remove as contas a pagar PENDENTES (um serviço que não aconteceu não pode seguir gerando despesa no DRE dos meses seguintes) e preserva os lançamentos PAGOS, porque aquele dinheiro saiu de verdade. Os lançamentos de quantidade também ficam: o §40.8 exige histórico. Aceita `reason` opcional no corpo.",
        request: `{ "reason": "O tratorista não voltou" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/service-jobs/:id/logs",
        auth: "Sessão · servicos:write · perfil fazenda",
        description:
          "Acrescenta produção a um serviço que dura vários dias, sem criar um serviço novo (§19, §20). A conta em aberto acompanha o total novo. §33: informe `hour_meter_start` e `hour_meter_end` no lugar de `quantity`, e as horas saem da diferença; os dois juntos com `quantity` é recusado. O horímetro final atualiza `Machine.hour_meter`, e SÓ ANDA PARA A FRENTE (um lançamento fora de ordem não faz a máquina voltar). Serviço `fechado` (empreito) recusa quantidade: o §16 não calcula por hora ou hectare.",
        request: `{ "quantity": 7, "occurred_at": "2026-09-02T12:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl...", "quantidade": 16, "total": 2400, "horas": null }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/service-jobs/:id/costs",
        auth: "Sessão · servicos:read · perfil fazenda",
        description:
          "Os custos do serviço (§21 a §25): a lista, o total e a soma por natureza. Cancelados ficam no histórico e saem da soma.",
        response: `200
{ "data": { "linhas": [], "total": 800, "por_natureza": { "mao_de_obra": 600, "pedagio": 200 } }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/service-jobs/:id/costs",
        auth: "Sessão · servicos:write · perfil fazenda",
        description:
          "Registra um custo. Com `kind: \"combustivel\"` ou `product_id`, é o combustível do §21: SE o produto existir no estoque, baixa a quantidade informada (§35); sem produto cadastrado, o custo entra do mesmo jeito, sem baixa. `amount` e `unit_price` são as duas formas do §22 de dizer o valor (o total informado vence); sem nenhum dos dois, o custo fica com valor nulo. ⚠️ O combustível NUNCA gera lançamento financeiro: o diesel já virou despesa quando foi comprado (decisão 17). Nas outras naturezas, `saiu_do_caixa: true` gera a despesa no Financeiro, apontando para o CUSTO, nunca para o serviço, para o dinheiro que saiu não aparecer como se o cliente tivesse pagado.",
        request: `{ "kind": "combustivel", "product_id": "cl...", "quantity": 80, "unit_price": 6 }`,
        response: `201
{ "data": { "id": "cl...", "kind": "combustivel", "amount": 480, "gerou_lancamento": false, "baixou_estoque": true }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/service-jobs/:id/status",
        auth: "Sessão · servicos:write · perfil fazenda",
        description:
          "Começa ou encerra o serviço (§42): `status: \"em_andamento\"` ou `\"concluido\"`. Concluir NÃO quita nada: o §42 pergunta se o cliente já pagou DEPOIS de mostrar quantidade, total e o que falta receber, e a resposta é outro passo (`POST .../payments`). Serviço cancelado devolve 409.",
        request: `{ "status": "concluido" }`,
        response: `200
{ "data": { "id": "cl...", "status": "concluido", "quantidade": 10, "total": 3000, "a_receber": 3000 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/workers/:id/logs",
        auth: "Sessão · mao_de_obra:read · perfil fazenda",
        description:
          "As anotações do trabalhador: atividade (§12) e ausência (§34), da mais recente para a mais antiga. ⚠️ Guard `mao_de_obra`, e não `servicos`: quem não pode ver o salário de alguém não pode ver as faltas dele.",
        response: `200
{ "data": [{ "id": "cl...", "kind": "falta", "occurred_at": "2026-09-02T12:00:00.000Z", "description": null }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/workers/:id/logs",
        auth: "Sessão · mao_de_obra:write · perfil fazenda",
        description:
          "Registra atividade ou ausência. ⚠️ NADA aqui calcula nada, e isso é o requisito: o §34 diz que o Tibé não deve calcular consequências trabalhistas, então uma FALTA não gera desconto e não toca na previsão de pagamento. Férias, 13º, FGTS, INSS e rescisão continuam com o contador (§35). `atividade` exige descrição; as ausências dispensam, porque o tipo já é a informação inteira.",
        request: `{ "kind": "falta", "occurred_at": "2026-09-02T12:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl...", "kind": "falta" }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/workers/:id/logs/:logId",
        auth: "Sessão · mao_de_obra:write · perfil fazenda",
        description:
          "Apaga uma anotação. ⚠️ Aqui apagar é apagar mesmo, e é a única exceção do módulo ao 'desativar, nunca apagar' que vale para Fazenda, Pasto, Contato e Trabalhador: uma anotação errada não é histórico de dinheiro, e registrar 'folga' no dia errado sem poder corrigir seria pior que perder a linha.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Meu Dia (tarefas)",
    note: "Módulo 27. Tarefas são compartilhadas dentro do tenant (visíveis a todo mundo, não privadas por usuário). Concluir/cancelar só pelo painel: o agente WhatsApp só cria.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/tasks",
        auth: "Sessão · tarefas:read",
        description: "Lista as tarefas do tenant. `effective_status` inclui \"overdue\" (calculado: pending + due_date no passado), nunca gravado.",
        response: `200
{ "data": [{ "id": "cl...", "title": "Comprar sal mineral", "due_date": "...", "remind": true, "status": "pending", "effective_status": "pending", "...": "..." }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/tasks",
        auth: "Sessão · tarefas:write",
        description:
          "Cria uma tarefa. Só o título é obrigatório: data, horário, responsável, prioridade, fazenda, observação e recorrência são opcionais. Horário e recorrência sem data são recusados.",
        request: `{ "title": "Vacinar os bezerros", "due_date": "2026-09-18T00:00:00.000Z", "due_time": "14:00", "priority": "urgente", "recurrence": "semanal" }`,
        response: `201
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/tasks/:id",
        auth: "Sessão · tarefas:write",
        description:
          "Conclui, cancela ou edita uma tarefa. Concluir uma recorrente cria a próxima e devolve o id dela em `next_task_id`. Cancelar mantém o histórico.",
        request: `{ "status": "completed" }`,
        response: `200
{ "data": { "id": "cl...", "next_task_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/tasks/:id",
        auth: "Sessão · tarefas:write",
        description: "Apaga uma tarefa de vez. Para manter o histórico, use o PATCH com status cancelled.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/tasks/:id/postpone",
        auth: "Sessão · tarefas:write",
        description: "Adia uma tarefa pendente para outra data. Tarefa concluída ou cancelada é recusada.",
        request: `{ "due_date": "2026-09-19T00:00:00.000Z" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/meu-dia",
        auth: "Sessão · tarefas:read",
        description:
          "As seções do Meu Dia (atenção, hoje, próximos dias e sem data), já na ordem de importância. Lê ao vivo tarefas, contas, vacinas, serviços agendados, estadias e estoque baixo. `?property_id=` filtra por fazenda; item sem fazenda aparece em todas. O Fiscal e o Administrativo do Meu Empório recebem as listas vazias. Quem vê o Meu Empório recebe também os itens dele (origens `emporio_pagar`, `emporio_fiado`, `emporio_turno` (turno de caixa aberto desde antes de hoje, para quem trabalha na loja: \"Caixa 2 da Loja Centro aberto desde 03/11\"), `emporio_entrega` (soma das sangrias e malotes aguardando o gerente, para o Gestor da loja para cima: \"R$ 130,00 aguardando o gerente na Loja Centro\") e, só para o dono e o gerente geral, `emporio_equipe`: loja sem Gestor, sem data, com link para `/emporio/equipe`; com a loja no título). O devedor sem cadastro com conta vencida ganha um item por nome (origem `emporio_fiado`, \"Receber de <nome> (conta vencida)\", com a soma vencida, o vencimento mais antigo e link para `/emporio/financeiro/receber`), só para quem tem a permissão do dinheiro e nas lojas em que a tem. Quem é só da loja recebe apenas os itens do Empório, nenhuma seção da fazenda; a conta do Empório nunca entra para quem não o vê.",
        response: `200
{ "data": { "atencao": [...], "hoje": [{ "origem": "pagar", "titulo": "Pagar João", "valor": 2500, "dias": 0, "...": "..." }], "proximos": [...], "sem_data": [...] }, "meta": { "total": 12 } }`,
      },
    ],
  },
  {
    title: "Lavoura: Talhões e ciclos",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/plots",
        auth: "Sessão · lavoura:read · perfil fazenda",
        description: "Lista talhões, com o ciclo ativo (se houver) embutido.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Talhão 1", "area_hectares": 40, "property_name": "Sede", "active_cycle": { "id": "cl...", "crop_name": "Soja", "status": "growing" } }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/plots",
        auth: "Sessão · lavoura:write · perfil fazenda",
        description: "Cadastra talhão. Rejeita propriedade arquivada.",
        request: `{ "name": "Talhão 1", "area_hectares": 40, "property_id": "cl..." }`,
        response: `201
{ "data": { "id": "cl...", "name": "Talhão 1", "area_hectares": 40 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/plots/:id",
        auth: "Sessão · lavoura:read · perfil fazenda",
        description: "Detalhe do talhão: ciclo ativo e histórico completo de ciclos.",
        response: `200
{ "data": { "id": "cl...", "name": "Talhão 1", "active_cycle": { "id": "cl...", "status": "growing" }, "cycles": [ { "id": "cl...", "status": "growing" } ] } }`,
      },
      {
        method: "GET",
        path: "/api/v1/plots/:id/cycles",
        auth: "Sessão · lavoura:read · perfil fazenda",
        description: "Lista os ciclos do talhão.",
        response: `200
{ "data": [{ "id": "cl...", "crop_name": "Soja", "status": "growing" }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/plots/:id/cycles",
        auth: "Sessão · lavoura:write · perfil fazenda",
        description: "Inicia novo ciclo. Rejeita se o talhão já tem um ciclo planted/growing ativo.",
        request: `{ "crop_name": "Soja", "planted_at": "2026-09-01T00:00:00.000Z", "expected_harvest_at": "2027-01-15T00:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl...", "crop_name": "Soja", "status": "planted" } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/cycles/:id/harvest",
        auth: "Sessão · lavoura:write · perfil fazenda",
        description: "Registra colheita. Muda status para harvested.",
        request: `{ "harvested_at": "2027-01-20T00:00:00.000Z", "yield_amount": 2400, "yield_unit": "saca" }`,
        response: `200
{ "data": { "id": "cl...", "status": "harvested", "yield_amount": 2400, "yield_unit": "saca" } }`,
      },
      {
        method: "GET",
        path: "/api/v1/cycles/:id/summary",
        auth: "Sessão · lavoura:read · perfil fazenda",
        description: "Custo total de insumos, custo por hectare, e produtividade por hectare (se já colhido).",
        response: `200
{ "data": { "total_input_cost": 3200, "area_hectares": 40, "cost_per_hectare": 80, "yield_amount": 2400, "productivity_per_hectare": 60 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/cycles/:id/inputs",
        auth: "Sessão · lavoura:read · perfil fazenda",
        description: "Lista insumos aplicados no ciclo.",
        response: `200
{ "data": [{ "id": "cl...", "input_type": "fertilizer", "name": "NPK 04-14-08", "cost": 1800 }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/cycles/:id/inputs",
        auth: "Sessão · lavoura:write · perfil fazenda",
        description: "Registra insumo aplicado. cost, se informado, gera FinancialEntry de despesa.",
        request: `{ "input_type": "fertilizer", "name": "NPK 04-14-08", "quantity": 800, "unit": "kg", "cost": 1800 }`,
        response: `201
{ "data": { "id": "cl...", "name": "NPK 04-14-08", "cost": 1800 } }`,
      },
    ],
  },
  {
    title: "Prestador de Serviço",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/service-clients",
        auth: "Sessão · prestador:read · perfil prestador",
        description: "Lista clientes. ?q= busca por nome ou telefone.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Sítio Esperança", "phone": "22988884444" }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/service-clients",
        auth: "Sessão · prestador:write · perfil prestador",
        description: "Cadastra cliente do prestador.",
        request: `{ "name": "Sítio Esperança", "document": "12345678900", "phone": "22988884444", "email": null, "notes": null }`,
        response: `201
{ "data": { "id": "cl...", "name": "Sítio Esperança" } }`,
      },
      {
        method: "GET",
        path: "/api/v1/service-clients/:id/summary",
        auth: "Sessão · prestador:read · perfil prestador",
        description: "Total faturado (ordens invoiced), total pendente (completed não faturadas) e histórico. Usado também pelo agente WhatsApp (\"quanto o cliente X me deve\").",
        response: `200
{ "data": { "client_id": "cl...", "client_name": "Sítio Esperança", "total_invoiced": 1200, "total_pending": 300, "orders_count": 4, "last_order_at": "..." } }`,
      },
      {
        method: "GET",
        path: "/api/v1/services",
        auth: "Sessão · prestador:read · perfil prestador",
        description: "Catálogo de serviços do tenant.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Diária de trator", "pricing_type": "day", "unit_price": 450 }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/services",
        auth: "Sessão · prestador:write · perfil prestador",
        description: "Cadastra tipo de serviço.",
        request: `{ "name": "Diária de trator", "pricing_type": "day", "unit_price": 450 }`,
        response: `201
{ "data": { "id": "cl...", "name": "Diária de trator", "unit_price": 450 } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/services/:id",
        auth: "Sessão · prestador:write · perfil prestador",
        description: "Edita valor/nome/tipo. Não afeta ordens já registradas (o valor é gravado na ordem no momento da criação).",
        request: `{ "unit_price": 480 }`,
        response: `200
{ "data": { "id": "cl...", "unit_price": 480 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/service-orders",
        auth: "Sessão · prestador:read · perfil prestador",
        description: "Lista ordens. Filtros: status, service_client_id.",
        response: `200
{ "data": [{ "id": "cl...", "client_name": "Sítio Esperança", "service_name": "Diária de trator", "total_value": 450, "status": "completed" }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/service-orders",
        auth: "Sessão · prestador:write · perfil prestador",
        description: "Registra ordem. total_value = quantity × unit_price do serviço. Status inicial: scheduled (data futura) ou completed (hoje/passado).",
        request: `{ "service_client_id": "cl...", "service_id": "cl...", "quantity": 1, "performed_at": "2026-07-08T00:00:00.000Z" }`,
        response: `201
{ "data": { "id": "cl...", "total_value": 450, "status": "completed" } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/service-orders/:id/status",
        auth: "Sessão · prestador:write · perfil prestador",
        description: "Transição sequencial estrita scheduled → completed → invoiced. Ao chegar em invoiced, gera FinancialEntry de receita (pending, due_date = performed_at).",
        request: `{ "status": "invoiced" }`,
        response: `200
{ "data": { "id": "cl...", "status": "invoiced" } }`,
      },
    ],
  },
  {
    title: "Financeiro",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/financial-entries",
        auth: "Sessão · financeiro:read",
        description: "Lista lançamentos. Filtros: start, end (sobre due_date), entry_type, category, related_module, status, area (fazenda | emporio | tudo; inválido: 422 `area`). `area`: aceito e ignorado desde 07/11/2026: o Financeiro do Tibé é só da fazenda; o Empório tem o seu em /api/v1/emporio/finance.",
        response: `200
{ "data": [{ "id": "cl...", "entry_type": "expense", "category": "Insumo (fertilizer) - NPK", "amount": 1800, "status": "pending" }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/financial-entries",
        auth: "Sessão · financeiro:write",
        description: "Lançamento manual (related_module sempre \"geral\": lançamentos de outros módulos são criados automaticamente pelas próprias ações daquele módulo).",
        request: `{ "entry_type": "expense", "category": "Combustível", "amount": 350, "due_date": "2026-07-15T00:00:00.000Z", "notes": null }`,
        response: `201
{ "data": { "id": "cl...", "entry_type": "expense", "amount": 350, "status": "pending" } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/financial-entries/:id",
        auth: "Sessão · financeiro:write",
        description: "Edita lançamento manual.",
        request: `{ "amount": 380 }`,
        response: `200
{ "data": { "id": "cl...", "amount": 380 } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/financial-entries/:id/pay",
        auth: "Sessão · financeiro:write",
        description:
          "Quita a conta de uma vez. Desde o Módulo 35 isso registra um pagamento do SALDO restante: uma conta de R$ 10.000 com R$ 4.000 já pagos é quitada com um pagamento de R$ 6.000.",
        request: `{ "paid_at": "2026-07-10T00:00:00.000Z" }`,
        response: `200
{ "data": { "id": "cl...", "status": "paid", "paid_at": "..." } }`,
      },
      {
        method: "GET",
        path: "/api/v1/financial-entries/:id/payments",
        auth: "Sessão · financeiro:read",
        description:
          "Os pagamentos da conta, do mais recente para o mais antigo. `meta` traz o derivado: valor, pago, saldo e situacao (em_aberto, parcialmente_paga, paga, cancelada). O valor pago é sempre a SOMA dos pagamentos, nunca um campo gravado.",
        response: `200
{ "data": [{ "id": "cl...", "amount": 4000, "paid_at": "...", "method": "pix" }], "meta": { "total": 1, "valor": 10000, "pago": 4000, "saldo": 6000, "situacao": "parcialmente_paga" } }`,
      },
      {
        method: "POST",
        path: "/api/v1/financial-entries/:id/payments",
        auth: "Sessão · financeiro:write",
        description:
          "Registra um pagamento (ou recebimento) parcial, §13 e §14. Recusa com 422 e `field: \"amount\"` quando o valor estoura o saldo, e com ENTRY_CANCELLED quando a conta está cancelada. `method` é opcional: quem paga metade no PIX e metade em dinheiro registra dois pagamentos.",
        request: `{ "amount": 4000, "paid_at": "2026-09-10T00:00:00.000Z", "method": "pix", "notes": "primeira parcela" }`,
        response: `201
{ "data": { "id": "cl..." }, "meta": { "valor": 10000, "pago": 4000, "saldo": 6000, "situacao": "parcialmente_paga" } }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/financial-entries/:id/payments/:paymentId",
        auth: "Sessão · financeiro:write",
        description:
          "Desfaz um pagamento registrado por engano. A linha é apagada, e a conta volta a dever o que voltou a faltar: sai de 'paga' se deixar de estar coberta. O histórico do LANÇAMENTO continua intacto.",
        response: `200
{ "data": { "entry_id": "cl..." }, "meta": { "valor": 10000, "pago": 0, "saldo": 10000, "situacao": "em_aberto" } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/financial-entries/:id/postpone",
        auth: "Sessão · financeiro:write",
        description: "Adia o vencimento (Módulo 28). Só para lançamento pending; sem restrição de origem (related_module).",
        request: `{ "due_date": "2026-08-20T00:00:00.000Z" }`,
        response: `200
{ "data": { "id": "cl...", "due_date": "..." } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/financial-entries/:id/cancel",
        auth: "Sessão · financeiro:write",
        description: "Cancela um lançamento (Módulo 28). Sem restrição de origem nem de status atual; só muda status para \"cancelled\", não apaga.",
        response: `200
{ "data": { "id": "cl...", "status": "cancelled" } }`,
      },
      {
        method: "GET",
        path: "/api/v1/financial-categories",
        auth: "Sessão · financeiro:read",
        description: "Lista categorias de receita/despesa do tenant (Módulo 28). Filtro opcional: entry_type.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Ração", "entry_type": "expense", "active": true }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/financial-categories",
        auth: "Sessão · financeiro:write",
        description: "Cria uma categoria.",
        request: `{ "name": "Frete", "entry_type": "expense" }`,
        response: `201
{ "data": { "id": "cl...", "name": "Frete", "entry_type": "expense", "active": true }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/financial-categories/:id",
        auth: "Sessão · financeiro:write",
        description: "Renomeia ou ativa/desativa uma categoria.",
        request: `{ "active": false }`,
        response: `200
{ "data": { "id": "cl...", "name": "Frete", "active": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/alert-preferences",
        auth: "Sessão · alertas:read",
        description: "Lista os 7 tipos de alerta com seu estado atual (Módulo 28). Ausência de preferência gravada = habilitado.",
        response: `200
{ "data": [{ "alert_type": "harvest_near", "enabled": true }], "meta": { "total": 7 } }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/alert-preferences",
        auth: "Sessão · alertas:write",
        description: "Liga/desliga um tipo de alerta pro tenant inteiro. Nunca mexe em canal (push/WhatsApp/email): isso continua sendo decisão do notify() (Onda 2).",
        request: `{ "alert_type": "harvest_near", "enabled": false }`,
        response: `200
{ "data": { "alert_type": "harvest_near", "enabled": false }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/financial/cash-flow",
        auth: "Sessão · financeiro:read",
        description: "Saldo por período (regime de caixa), agrupado por dia ou mês. Query: start, end, group_by=day|month, related_module, area (fazenda | emporio | tudo; 422 `area`). `area`: aceito e ignorado desde 07/11/2026: o Financeiro do Tibé é só da fazenda; o Empório tem o seu em /api/v1/emporio/finance.",
        response: `200
{ "data": [{ "period": "2026-06", "income": 8000, "expense": 5200, "balance": 2800 }], "meta": { "group_by": "month" } }`,
      },
      {
        method: "GET",
        path: "/api/v1/financial/dre",
        auth: "Sessão · financeiro:read",
        description: "Receita e despesa agrupadas por módulo, com resultado por módulo e total geral. Query: start, end, area (fazenda | emporio | tudo; 422 `area`). `area`: aceito e ignorado desde 07/11/2026: o Financeiro do Tibé é só da fazenda; o Empório tem o seu em /api/v1/emporio/finance.",
        response: `200
{ "data": { "period": { "start": "2026-06-01", "end": "2026-06-30" }, "by_module": [{ "module": "rebanho", "total_income": 4500, "total_expense": 245, "result": 4255 }], "total_result": 4255 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/financial/upcoming",
        auth: "Sessão · financeiro:read",
        description: "Lançamentos pending com due_date nos próximos 7 dias. Query: area (fazenda | emporio | tudo; 422 `area`). `area`: aceito e ignorado desde 07/11/2026: o Financeiro do Tibé é só da fazenda; o Empório tem o seu em /api/v1/emporio/finance.",
        response: `200
{ "data": [{ "id": "cl...", "entry_type": "expense", "category": "Combustível", "amount": 350, "due_date": "...", "related_module": "geral" }] }`,
      },
      {
        method: "GET",
        path: "/api/v1/financial/report/link",
        auth: "Sessão · financeiro:read",
        description: "Gera um link assinado (HMAC, válido por 1h) para o PDF do relatório financeiro do período. Query: start, end, area (fazenda | emporio | tudo; 422 `area`). `area`: aceito e ignorado desde 07/11/2026: o Financeiro do Tibé é só da fazenda; o Empório tem o seu em /api/v1/emporio/finance. Usado pelo botão \"Exportar relatório\".",
        response: `200
{ "data": { "report_url": "https://.../api/v1/financial/report?token=...", "expires_in_seconds": 3600 } }`,
      },
      {
        method: "GET",
        path: "/api/v1/financial/report",
        auth: "Público: autorização pelo token assinado, não por sessão (o link pode ser aberto fora do navegador logado, ex: WhatsApp)",
        description: "Gera o PDF sob demanda a partir do token e transmite direto na resposta (Content-Type: application/pdf). Não há armazenamento: o arquivo não fica salvo em nenhum lugar. O PDF é sempre da fazenda (o `area` do token é ignorado desde 07/11/2026).",
        response: `200: corpo binário (application/pdf), Content-Disposition: attachment
401 se o token for inválido ou tiver expirado`,
      },
    ],
  },
  {
    title: "Minha Lista de Compra (Módulo 36)",
    note: "Anotar um item NÃO é uma compra: nada aqui mexe em estoque ou financeiro. A compra só acontece por /purchase, que passa por Negociações.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/shopping-items",
        auth: "Sessão · rebanho:read · perfil fazenda ou emporio",
        description:
          "A lista. Sem ?status=, devolve os PENDENTES, urgentes primeiro. Filtros: status=pendente|comprado|removido, property_id, establishment_id, priority, place, purpose. meta.units traz as unidades para o seletor.",
        response: `200
{ "data": [{ "id": "cl...", "description": "Sal mineral", "quantity": 10, "unit": "saca", "priority": "urgente", "status": "pendente" }], "meta": { "total": 1, "units": [] } }`,
      },
      {
        method: "POST",
        path: "/api/v1/shopping-items",
        auth: "Sessão · rebanho:write · perfil fazenda ou emporio",
        description:
          "Anota um item. Só description é obrigatória. `establishment_id` (opcional) liga o item a uma loja do Empório visível ao usuário (404 no campo se não for); junto com `property_id`, 422 no campo `establishment_id`. Item parecido já pendente é recusado com ITEM_JA_NA_LISTA (409) para que a pergunta do §19.7 possa ser feita; repetir com permitir_duplicata: true adiciona assim mesmo. Material de uso e consumo é 422 `PRODUTO_DE_USO_E_CONSUMO` no campo `product_id` em item de loja, e também sem loja quando o produto foi criado no Empório (produto da fazenda que também é material continua aceito em item da fazenda).",
        request: `{ "description": "Sal mineral", "quantity": 10, "unit": "saca", "priority": "urgente" }`,
        response: `201
{ "data": { "id": "cl...", "description": "Sal mineral", "quantity": 10, "unit": "saca", "priority": "urgente", "status": "pendente", "negotiation_id": null }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/shopping-items/:id",
        auth: "Sessão · rebanho:write · perfil fazenda ou emporio",
        description:
          "Sem acao, edita os campos que vierem (a quantidade pode chegar depois). acao=concluir tira da lista sem gerar nada. acao=repetir cria um item novo igual, sem tocar no antigo. Item que já saiu da lista não é editável (NOT_EDITABLE). Mandar `product_id` de material de uso e consumo segue a regra do POST (422 `PRODUTO_DE_USO_E_CONSUMO` no campo `product_id`), pela loja que o item já tem. A mesma recusa vale em `acao=repetir`, pelo produto e pela loja do item repetido.",
        request: `{ "acao": "concluir" }`,
        response: `200
{ "data": { "id": "cl...", "description": "Sal mineral", "status": "comprado", "priority": "urgente" }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/shopping-items/:id",
        auth: "Sessão · rebanho:write · perfil fazenda ou emporio",
        description:
          "Remove da lista. NÃO apaga a linha: o item vira status removido e continua no histórico.",
        response: `200
{ "data": { "id": "cl...", "description": "Sal mineral", "status": "removido", "priority": "normal" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/shopping-items/:id/purchase",
        auth: "Sessão · rebanho:write · perfil fazenda (ou emporio, quando há loja)",
        description:
          "Com `establishment_id` (no corpo ou já no item) o item vira uma compra simples do Empório: à vista, recebida, um item, `operation_key` derivada do item (repetir não duplica); exige produto que esteja no Empório e a quantidade é lida na unidade-base; a resposta traz `purchase_id` e `negotiation_id: null`. Com `paid_from` (`{ establishment_id, cash_register_id? }` ou `{ bank_account_id }`) a compra sai paga: gaveta sem saldo, 409 `INSUFFICIENT_CASH`; conta bancária sem saldo, 409 `SALDO_NEGATIVO_CONFIRMAR` com `error.details` `{ saldo_atual, saldo_resultante }`, sem gravar nada, e o reenvio com `confirmar_saldo_negativo: true` (opcional, boolean) deixa a conta negativa (Q402). Sem loja, o caminho da fazenda: o item vira compra de verdade: despesa, conta a pagar quando não foi à vista, e entrada no estoque, tudo por Negociações (type: compra_produto). Produto, quantidade e fazenda saem do item quando já estiverem lá. Item sem produto é recusado com PRODUTO_NECESSARIO no campo product_id: repita com product_id de um produto existente, ou com novo_produto para cadastrar na hora. A conclusão do item entra na MESMA transação da compra. No caminho da fazenda, material de uso e consumo criado no Empório (do pedido ou do item) é 422 `PRODUTO_DE_USO_E_CONSUMO` no campo `product_id`, sem gravar nada; produto da fazenda que também é material compra normalmente.",
        request: `{ "amount": 1800, "pago": true, "novo_produto": { "unit": "saca", "category_id": "cl..." } }`,
        response: `201
{ "data": { "item_id": "cl...", "negotiation_id": "cl...", "product_id": "cl..." }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Alertas",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/alerts",
        auth: "Sessão · alertas:read",
        description: "Lista alertas. Filtros: type, status.",
        response: `200
{ "data": [{ "id": "cl...", "alert_type": "vaccine_due", "message": "🐄 Atenção: a vacina de aftosa do animal 1234 vence em 3 dias", "status": "pending" }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/v1/alerts/:id/shopping-item",
        auth: "Sessão · rebanho:write · perfil fazenda",
        description:
          "Manda o produto de um alerta low_stock para a Lista de Compra (Módulo 36, §13), com unidade e categoria já preenchidas, e dispensa o alerta. Nunca roda sozinho: o sistema não adiciona sem confirmação. Produto já pendente na lista devolve ITEM_JA_NA_LISTA (409); repita com permitir_duplicata: true.",
        request: `{ "permitir_duplicata": false }`,
        response: `201
{ "data": { "id": "cl...", "description": "Sal mineral", "status": "pendente", "priority": "normal" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/v1/alerts/:id/dismiss",
        auth: "Sessão · alertas:write",
        description: "Marca um alerta como resolvido manualmente.",
        response: `200
{ "data": { "id": "cl...", "status": "dismissed" } }`,
      },
    ],
  },
  {
    title: "Notificações (push web)",
    note: "Push é por PESSOA: um alerta vai para os aparelhos de quem o recebe, nunca para os de outra pessoa do mesmo tenant, e é o resultado DESSA pessoa que decide se o WhatsApp entra como reserva. A inscrição guarda o endpoint do navegador porque uma pessoa pode ter vários aparelhos. Inscrição que o serviço de push reporta morta (404/410) some na hora; três falhas seguidas de outro tipo também.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/notifications/public-key",
        auth: "Sessão",
        description: "Devolve a chave pública VAPID que o navegador precisa para criar a inscrição. Quando o push não está configurado no ambiente (VAPID ausente), responde 200 com `vapid_public_key: null`: ausência não é erro, e o cliente simplesmente não oferece o push.",
        response: `200
{ "data": { "vapid_public_key": "BEl62i..." }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/notifications/subscribe",
        auth: "Sessão",
        description: "Se o servidor conhece este aparelho (`?endpoint=`) para a pessoa da sessão. A tela de alertas usa para não dizer \"ativas neste navegador\" sobre uma inscrição que o servidor já podou.",
        response: `200
{ "data": { "subscribed": true }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/notifications/subscribe",
        auth: "Sessão",
        description: "Registra o aparelho para receber push. Idempotente por endpoint: reinscrever o mesmo navegador atualiza a inscrição existente em vez de duplicar.",
        request: `{ "endpoint": "https://fcm.googleapis.com/fcm/send/...", "keys": { "p256dh": "...", "auth": "..." } }`,
        response: `201
{ "data": { "subscribed": true }, "meta": {} }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/notifications/subscribe",
        auth: "Sessão",
        description: "Cancela a inscrição daquele endpoint (o usuário desliga a notificação no aparelho). `deleted` diz quantas linhas saíram: 0 quando o endpoint não é desta pessoa, e aí `unsubscribed` é false.",
        request: `{ "endpoint": "https://fcm.googleapis.com/fcm/send/..." }`,
        response: `200
{ "data": { "unsubscribed": true, "deleted": 1 }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/v1/cep/:cep",
        auth: "Sessão",
        description: "Endereço de um CEP (8 números, com ou sem traço), para os formulários preencherem rua, bairro, cidade e UF. O servidor consulta o ViaCEP e, se ele falhar ou demorar (3 s), a BrasilAPI; só o CEP sai para fora. Resultado guardado 30 dias (inexistente, 1 dia). Limite de 60 buscas por usuário por minuto. Campos vazios vêm `null`. Recusas: 422 `VALIDATION_ERROR` em `cep` (CEP sem 8 números), 404 `NOT_FOUND` (CEP não existe), 503 `SERVICE_UNAVAILABLE` (os dois serviços fora), 429 `RATE_LIMITED`.",
        response: `200
{ "data": { "cep": "38701044", "street": "Rua Exemplo", "district": "Centro", "city": "Patos de Minas", "state": "MG" }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Preferências do tenant",
    endpoints: [
      {
        method: "POST",
        path: "/api/v1/tenant/active-property",
        auth: "Sessão · rebanho:read",
        description:
          "Define a propriedade ativa do seletor do topo, que filtra o painel inteiro. Guardada em cookie, não no banco: qual propriedade estou olhando agora é preferência de sessão, não dado de negócio. `property_id: null` limpa o filtro (volta para \"todas\").",
        request: `{ "property_id": "cl..." }`,
        response: `200
{ "data": { "property_id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/v1/tenant/plan",
        auth: "Sessão (sem guard de propósito)",
        description:
          "Confirma o plano escolhido em /escolher-plano, marcando `plan_confirmed`. Não passa por guard() de propósito: o guard exige plano confirmado, então quem ainda não confirmou nunca conseguiria confirmar (deadlock).",
        request: `{ "plan": "fazenda" }`,
        response: `200
{ "data": { "plan": "fazenda" }, "meta": {} }`,
      },
    ],
  },
  {
    title: "Cobrança (Asaas)",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/billing/subscription",
        auth: "Sessão · assinatura:read (acessível mesmo com a conta bloqueada)",
        description: "Plano e status atuais: de Subscription se existir, senão inferido do Tenant (trial).",
        response: `200
{ "data": { "plan": "fazenda", "status": "active", "next_due_date": "2026-08-10T00:00:00.000Z", "trial_ends_at": null } }`,
      },
      {
        method: "POST",
        path: "/api/v1/billing/subscribe",
        auth: "Sessão · assinatura:write, só OWNER (acessível mesmo com a conta bloqueada: é como o tenant regulariza)",
        description: "Cria ou troca a assinatura no Asaas. PIX e boleto retornam os dados para pagamento direto no painel; cartão de crédito retorna uma URL de redirecionamento para o checkout hospedado do Asaas (dados de cartão nunca tocam o backend do Tibé).",
        request: `{ "plan": "fazenda", "billing_type": "PIX" }`,
        response: `201 (PIX)
{ "data": { "method": "pix", "subscriptionId": "sub_...", "payload": "00020126...", "encodedImage": "data:image/png;base64,...", "expirationDate": "..." } }

201 (cartão)
{ "data": { "method": "redirect", "subscriptionId": "sub_...", "redirectUrl": "https://sandbox.asaas.com/checkoutSession/..." } }`,
      },
      {
        method: "POST",
        path: "/api/v1/billing/cancel",
        auth: "Sessão · assinatura:write, só OWNER (acessível mesmo com a conta bloqueada, pelo mesmo motivo de /subscribe)",
        description:
          "Cancela a assinatura no Asaas, marca `canceled` e grava `canceled_at`, registrando a transição em SubscriptionStatusLog. O acesso NÃO é bloqueado na hora: segue total até o fim do período pago (next_due_date), depois vira leitura por 60 dias, e só então bloqueia (getCancellationWindow em billing-access.ts). Quem cancela já vencido não tem período pago a honrar, e a janela de 60 dias começa no próprio cancelamento. Devolve 404 quando não há assinatura no Asaas para cancelar.",
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/webhooks/asaas",
        auth: "Header asaas-access-token (comparado contra ASAAS_WEBHOOK_TOKEN, cadastrado no painel do Asaas)",
        description: "Recebe eventos de pagamento. PAYMENT_CONFIRMED → Subscription ativa + next_due_date atualizado. PAYMENT_OVERDUE → status overdue. PAYMENT_DELETED → status canceled. Outros eventos são reconhecidos (200) sem processamento.",
        request: `{ "event": "PAYMENT_CONFIRMED", "payment": { "subscription": "sub_...", "customer": "cus_...", "value": 197.00, "status": "CONFIRMED" } }`,
        response: `200
{ "data": { "received": true, "processed": true } }`,
      },
    ],
  },
  {
    title: "Agente WhatsApp (rotas internas)",
    note: "Chamadas pelo N8N, não pelo navegador: autenticadas por header x-internal-secret (INTERNAL_API_SECRET), não por sessão de usuário.",
    endpoints: [
      {
        method: "POST",
        path: "/api/internal/whatsapp/resolve-contact",
        auth: "Header x-internal-secret",
        description: "Identifica tenant e usuário a partir do telefone de origem. Único endpoint que legitimamente faz lookup cross-tenant (ainda não se sabe o tenant). Cria o WhatsAppContact no primeiro contato.",
        request: `{ "phone": "5522999990000" }`,
        response: `200 (identificado)
{ "data": { "identified": true, "tenant_id": "cl...", "user_id": "cl...", "user_name": "Maria", "role": "OWNER", "active_profiles": ["fazenda"] }, "meta": { "first_contact": false, "suggested_reply": null, "recent_history": [] } }

200 (não identificado)
{ "data": { "identified": false } }`,
      },
      {
        method: "POST",
        path: "/api/internal/whatsapp/execute-action",
        auth: "Header x-internal-secret",
        description: "Executa a intenção já classificada pelo LLM, roteando para as mesmas lib/actions/* usadas pelo painel web. Loga a interação em AgentConversationLog. Desde a Fase 2 do agente, com a mesma resposta: por dentro grava o cursor da conversa e confere o usuário (ativo, no tenant) antes do replay.",
        request: `{ "tenant_id": "cl...", "user_id": "cl...", "intent": "registrar_peso", "parameters": { "ear_tag": "1234", "weight": 382 }, "message_text": "o boi 1234 pesou 382" }`,
        response: `200
{ "data": { "reply_text": "Peso de 382 kg registrado para o animal 1234. GMD: 0.65 kg/dia.", "requires_confirmation": false, "auxiliary_data": {}, "report_url": null } }`,
      },
      {
        method: "POST",
        path: "/api/internal/whatsapp/turno",
        auth: "Header x-internal-secret",
        description:
          "Turno inteiro do agente (Fase 2): recebe a mensagem consolidada, identifica o contato pelo telefone, entende a mensagem no Tibé (cursor da conversa quando há pergunta aberta, senão classificação em duas etapas por LLM), executa cada pedido pelo mesmo núcleo do execute-action e devolve as mensagens a enviar. `pode_humanizar` só é true para texto sem número, sem confirmação pendente e sem pergunta. `texto` só pode vir vazio com `recibo` (lido por imagem no n8n), que vai direto ao lançamento financeiro, sem classificar. Idempotente por `provider_message_id`: o reenvio devolve as mesmas mensagens com `replay: true`. Falha do modelo ou erro interno devolve as respostas já produzidas seguidas de uma frase fixa, sem registrar o turno: antes de executar qualquer pedido, a frase pede para mandar de novo; depois, avisa que parte pode já ter sido registrada e pede para conferir antes.",
        request: `{ "telefone": "5522999990000", "texto": "quantos animais eu tenho e o que tenho a pagar", "provider_message_id": "wamid.HBgM...", "recibo": null }`,
        response: `200
{ "data": { "mensagens": [{ "texto": "Seu rebanho possui atualmente 23 animais.\\nFêmeas: 3 | Machos: 20", "pode_humanizar": false, "report_url": null }, { "texto": "Nenhuma conta a pagar no período.", "pode_humanizar": true, "report_url": null }], "replay": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/internal/whatsapp/send-message",
        auth: "Header x-internal-secret",
        description:
          "Envia uma mensagem WhatsApp pelo provider ativo (Evolution ou Meta Cloud API, configurado no painel da plataforma). O N8N usa esta rota em vez de falar com o provider diretamente.",
        request: `{ "to": "+5511999990000", "text": "Peso registrado com sucesso." }`,
        response: `200
{ "data": { "provider": "evolution", "message_id": "BAE5..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/internal/whatsapp/buffer",
        auth: "Header x-internal-secret",
        description:
          "Junta mensagens picotadas numa só. Duas operações no mesmo endpoint, chamadas pelo n8n em volta de uma espera: `append` guarda o fragmento e devolve o token daquela execução; `flush` devolve o texto concatenado apenas se o token ainda for o último. Quando não for, responde `ready: false` e aquela execução do n8n deve encerrar sem responder nada, evitando que duas respostas saiam para a mesma pessoa.",
        request: `{ "op": "append", "phone": "5522999990000", "message_text": "cadastra 20" }

{ "op": "flush", "phone": "5522999990000", "token": 3 }`,
        response: `200 (append)
{ "data": { "token": 3 }, "meta": {} }

200 (flush, este é o último)
{ "data": { "ready": true, "message_text": "cadastra 20 bezerros" }, "meta": {} }

200 (flush, chegou mensagem mais nova)
{ "data": { "ready": false }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/internal/whatsapp/fetch-media",
        auth: "Header x-internal-secret",
        description:
          "Busca áudio, imagem ou documento decriptado sob demanda, pelo id da mensagem. Existe porque `webhookBase64: true` da Evolution não é confiável em produção (o campo simplesmente não vem no webhook, mesmo configurado), descoberto testando com áudio real. O n8n chama isto antes de transcrever ou extrair. Só suporta Evolution: a Meta Cloud API teria outro mecanismo de download, não implementado.",
        request: `{ "message_id": "BAE5F1..." }`,
        response: `200
{ "data": { "base64": "SUQzBAAAA...", "mimetype": "audio/ogg" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/internal/whatsapp/pending-flows",
        auth: "Header x-internal-secret",
        description:
          "Lembra quem abandonou um cadastro assistido no meio e limpa os fluxos vencidos. Chamado por um agendador do n8n a cada 15 minutos, e não pela Vercel Cron, que roda 1x/dia: lembrar no dia seguinte de um cadastro largado às 14h não ajuda ninguém. O n8n não decide nada, só acorda o Tibé; quem escolhe o destinatário, monta o texto e envia é esta rota. Varre todos os tenants ativos, por natureza.",
        response: `200
{ "data": { "sent": 2, "failed": 0, "expired_flows_purged": 1 }, "meta": { "tenants": 4 } }`,
      },
    ],
  },
  {
    title: "Jobs internos",
    endpoints: [
      {
        method: "GET",
        path: "/api/internal/jobs/generate-alerts",
        auth: "Header Authorization: Bearer (CRON_SECRET, injetado automaticamente pela Vercel Cron: ver vercel.json)",
        description: "Roda 1x/dia (09:00 UTC = 06:00 América/São Paulo). Gera alertas de vacina, colheita, conta a vencer, saldo negativo e trial acabando; dispara envio via WhatsApp. Varre também cadastros públicos expirados e a janela de arquivamento de quem cancelou (marca Tenant.archived_at, sem apagar nada). Idempotente por dia (lock no Redis) e por evento (não duplica Alert).",
        response: `200
{ "data": { "vaccine_due": 2, "harvest_near": 0, "bill_due": 1, "low_balance": 0, "trial_ending": 1, "sent": 3 }, "meta": { "date": "2026-07-10" } }`,
      },
      {
        method: "GET",
        path: "/api/internal/jobs/daily-digest",
        auth: "Header x-internal-secret",
        description:
          "Resumo diário do que importa no dia (contas a vencer, vacinas, tarefas), entregue por push quando o tenant tem aparelho inscrito e por WhatsApp quando não tem. Disparado 1x/dia pelo n8n, e não pela Vercel Cron, para não depender de um segundo slot de cron no plano da Vercel. Idempotente por dia com lock no Redis, em chave própria (separada da chave do job de alertas): responde `skipped: true` na segunda chamada do mesmo dia. Nunca sai por email, por decisão de produto: resumo diário por email todo dia é ruído.",
        response: `200
{ "data": { "sent": 3, "skipped": 1 }, "meta": { "date": "2026-08-04" } }

200 (2ª chamada no mesmo dia)
{ "data": { "skipped": true, "reason": "já executado hoje" }, "meta": { "date": "2026-08-04" } }`,
      },
    ],
  },
  {
    title: "Painel da Plataforma (Módulo 6)",
    note: "Namespace /api/platform/*, fora de /api/v1: autenticado por uma sessão de PlatformUser (cookie tibe-platform-session), nunca por sessão de tenant. \"equipe\" lê tenants; só master_admin vê KPIs financeiros e executa ações administrativas.",
    endpoints: [
      {
        method: "GET",
        path: "/api/platform/tenants",
        auth: "Sessão de PlatformUser (equipe ou master_admin)",
        description: "Lista todos os tenants do sistema, com status calculado (trial se não há Subscription, senão o status da Subscription), plano, perfis ativos. Filtros: status, plan, q (nome/documento), page, limit.",
        response: `200
{ "data": [{ "id": "cl...", "name": "Fazenda Boa Vista", "plan": "fazenda", "status": "active", "active_profiles": ["fazenda"], "created_at": "...", "subscription_status": "active", "next_due_date": "..." }], "meta": { "total": 1, "page": 1, "limit": 20 } }`,
      },
      {
        method: "GET",
        path: "/api/platform/tenants/:id",
        auth: "Sessão de PlatformUser",
        description: "Detalhe completo: dados cadastrais, origem (UTM), histórico de transições de assinatura (SubscriptionStatusLog) e resumo de uso (animais/talhões/ordens conforme perfis ativos). Lookup cross-tenant explícito: a exceção que dá nome ao módulo.",
        response: `200
{ "data": { "id": "cl...", "name": "...", "status": "active", "subscription": { "status": "active", "history": [{ "from_status": "overdue", "to_status": "active", "changed_by_platform_user_id": null, "created_at": "..." }] }, "usage": { "animals": 40, "plots": 3, "service_orders": 0 } } }`,
      },
      {
        method: "PATCH",
        path: "/api/platform/tenants/:id/status",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Força manualmente o status da assinatura (ex: reativar um tenant suspenso por erro). Exige uma Subscription existente (404 se o tenant nunca assinou). Grava em SubscriptionStatusLog com o PlatformUser responsável e o motivo: é o próprio log de auditoria.",
        request: `{ "status": "active", "reason": "reativado manualmente, erro no processamento do Asaas" }`,
        response: `200
{ "data": { "id": "cl...", "status": "active" } }`,
      },
      {
        method: "POST",
        path: "/api/platform/tenants",
        auth: "Sessão de PlatformUser · só master_admin",
        description:
          "Cria um tenant manualmente, para dar acesso de teste a uma equipe de cliente sem passar pelo cadastro público. Reusa a mesma lógica do cadastro (trial de 14 dias, checagem de documento e email duplicados), mas GERA uma senha temporária em vez de receber uma, e marca `must_change_password`: o usuário é obrigado a trocá-la antes de acessar qualquer outra coisa. Dispara a mensagem de boas-vindas por WhatsApp e email, em melhor esforço (falha no envio não impede a criação).",
        request: `{ "company_name": "Fazenda Santa Helena", "document": "12345678000199", "phone": "22999990000", "owner_name": "João", "owner_email": "joao@santahelena.com.br" }`,
        response: `201
{ "data": { "tenant_id": "cl...", "email": "joao@santahelena.com.br", "temp_password": "Xy9k2Qmz" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/platform/tenants/:id",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Corrige os dados cadastrais do tenant (razão social, documento, telefone, email de contato e plano). Todos os campos são opcionais: só o que vier é alterado.",
        request: `{ "name": "Fazenda Santa Helena LTDA", "plan": "grupo" }`,
        response: `200
{ "data": { "id": "cl...", "status": "active" }, "meta": {} }`,
      },
      {
        method: "PATCH",
        path: "/api/platform/tenants/:id/owner-email",
        auth: "Sessão de PlatformUser · só master_admin",
        description:
          "Troca o email de login do OWNER do tenant, para quando o cliente errou o endereço no cadastro e não consegue nem entrar nem recuperar a senha. Recusa se o email novo já pertencer a outro usuário (`User.email` é único globalmente).",
        request: `{ "email": "joao.novo@santahelena.com.br" }`,
        response: `200
{ "data": { "id": "cl..." }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/platform/tenants/:id/archive",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Arquiva ou desarquiva o tenant. Arquivar não apaga nada: tira o tenant das listas e dos KPIs sem perder histórico. `archived: false` reverte.",
        request: `{ "archived": true }`,
        response: `200
{ "data": { "id": "cl...", "archived_at": "2026-08-04T12:00:00.000Z" }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/platform/tenants/:id/features",
        auth: "Sessão de PlatformUser · equipe e master_admin",
        description: "Recursos em rollout da conta (Módulo 39): uma entrada por recurso conhecido. Recurso nunca ligado vem `enabled: false` e `user_ids: []`.",
        response: `200
{ "data": [{ "feature_key": "emporio", "enabled": true, "user_ids": [] }], "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/platform/tenants/:id/features/:key",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Liga ou desliga um recurso da conta. `user_ids` (opcional) restringe a quem da conta vê; vazio ou ausente libera a conta inteira, e a lista enviada substitui a anterior. Ligar `emporio` também ativa o perfil `emporio`; desligar só o desativa, sem apagar dado. Ligar `emporio_mudou` fecha o Empório da conta, que passou ao sistema próprio: as rotas dele respondem 403 `EMPORIO_MUDOU` e as telas levam ao endereço novo. 404 `NOT_FOUND` para chave ou conta desconhecida, 422 em `user_ids` quando algum usuário não é da conta.",
        request: `{ "enabled": true, "user_ids": ["cl..."] }`,
        response: `200
{ "data": { "feature_key": "emporio", "enabled": true, "user_ids": ["cl..."] }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/platform/tenants/:id/welcome-message",
        auth: "Sessão de PlatformUser · só master_admin",
        description:
          "Reenvia as boas-vindas com uma credencial que funciona. GERA uma senha temporária nova e remarca `must_change_password`, em vez de repetir a antiga: a senha original em claro não é recuperável (só o hash é salvo), então reenviar a mesma mensagem mandaria uma senha que o usuário talvez já tenha trocado. Exige `Tenant.phone`: falha inteira sem telefone, sem tentar só o email, porque o propósito da ação é reenviar pelo WhatsApp.",
        response: `200
{ "data": { "sent": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/platform/kpis/mrr",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "MRR atual (soma de PLAN_PRICES das assinaturas active) e breakdown por plano.",
        response: `200
{ "data": { "total_mrr": 691, "by_plan": { "campo": 97, "fazenda": 197, "grupo": 397 }, "active_subscriptions_count": 3 } }`,
      },
      {
        method: "GET",
        path: "/api/platform/kpis/mrr-trend",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Evolução de MRR nos últimos N meses (?months=6, padrão), reconstruída a partir de SubscriptionStatusLog: não é aproximação, é o status real de cada assinatura em cada checkpoint mensal.",
        response: `200
{ "data": [{ "period": "2026-02", "mrr": 394 }, { "period": "2026-03", "mrr": 591 }] }`,
      },
      {
        method: "GET",
        path: "/api/platform/kpis/churn",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Churn de clientes e de MRR no período (?period=30d|90d|12m). customer_churn = cancelados no período / ativos no início do período; mrr_churn = MRR perdido / MRR no início do período.",
        response: `200
{ "data": { "period": "30d", "customer_churn_pct": 5.5, "mrr_churn_pct": 4.2, "canceled_count": 1 } }`,
      },
      {
        method: "GET",
        path: "/api/platform/kpis/ltv",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "LTV simplificado: ticket médio mensal / churn mensal (30d). Devolve ltv: null (não Infinity) quando não há churn observado ainda: divisão por zero evitada.",
        response: `200
{ "data": { "ltv": 1763.6, "avg_ticket_mensal": 230.3, "churn_mensal_pct": 13.06 } }`,
      },
      {
        method: "GET",
        path: "/api/platform/kpis/funnel",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Funil de conversão trial → pago no período (?period=30d|90d|12m), com breakdown por lead_source_utm_source (null agrupa em \"sem origem\"/acesso direto) e tempo médio de conversão em dias.",
        response: `200
{ "data": { "period": "30d", "trials_created": 12, "converted_to_paid": 4, "conversion_rate_pct": 33.33, "avg_days_to_convert": 3.5, "by_source": [{ "utm_source": "instagram", "trials_created": 5, "converted": 2, "conversion_rate_pct": 40 }, { "utm_source": null, "trials_created": 7, "converted": 2, "conversion_rate_pct": 28.57 }] } }`,
      },
      {
        method: "GET",
        path: "/api/platform/team",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Lista a equipe da plataforma (PlatformUser).",
        response: `200
{ "data": [{ "id": "cl...", "name": "...", "email": "...", "role": "EQUIPE", "active": true }], "meta": { "total": 1 } }`,
      },
      {
        method: "POST",
        path: "/api/platform/team",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Convida novo membro: senha temporária exibida uma única vez na resposta (sem infra de email no projeto, mesmo padrão do convite de usuário de tenant).",
        request: `{ "name": "Novo Membro", "email": "membro@pleno.dev.br", "role": "EQUIPE" }`,
        response: `201
{ "data": { "id": "cl...", "temp_password": "Xy9k2Qmz" } }`,
      },
      {
        method: "PATCH",
        path: "/api/platform/team/:id/role",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Altera o papel de um membro. Não é possível alterar o próprio papel.",
        request: `{ "role": "MASTER_ADMIN" }`,
        response: `200
{ "data": { "id": "cl...", "role": "MASTER_ADMIN" } }`,
      },
      {
        method: "PATCH",
        path: "/api/platform/team/:id/active",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Ativa ou desativa um membro. Não é possível desativar a própria conta.",
        request: `{ "active": false }`,
        response: `200
{ "data": { "id": "cl...", "active": false } }`,
      },
      {
        method: "GET",
        path: "/api/platform/whatsapp-config",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Lista as configs de provider (credenciais sempre mascaradas: últimos 4 caracteres).",
        response: `200
{ "data": [ { "provider": "evolution", "active": true, "credentials_masked": { "api_key": "•••• 9876" }, "updated_at": "2026-07-11T12:00:00.000Z" } ], "meta": {} }`,
      },
      {
        method: "PUT",
        path: "/api/platform/whatsapp-config",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Cria/atualiza as credenciais de um provider (criptografadas em repouso). Não altera qual está ativo.",
        request: `{ "provider": "evolution", "credentials": { "base_url": "https://evo.up.railway.app", "api_key": "...", "instance": "tibe" } }`,
        response: `200
{ "data": { "provider": "evolution" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/platform/whatsapp-config/:provider/activate",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Ativa o provider (e desativa o outro, transacional). 404 se ainda não configurado.",
        response: `200
{ "data": { "provider": "meta_cloud_api" }, "meta": {} }`,
      },
      {
        method: "POST",
        path: "/api/platform/whatsapp-config/evolution/connect",
        auth: "Sessão de PlatformUser · só master_admin",
        description:
          "Cria (ou reusa) a instância na Evolution API e devolve o QR Code para parear o número lendo pelo celular. Configura o webhook de entrada no mesmo passo; `webhook_configured: false` indica que o pareamento pode funcionar mas as mensagens recebidas não chegarão ao n8n. Host inalcançável não derruba a rota: devolve `qrcode: null` em vez de erro, porque a Evolution é infraestrutura externa e instável por natureza.",
        response: `200
{ "data": { "instance": "tibe", "qrcode": "data:image/png;base64,...", "webhook_configured": true }, "meta": {} }`,
      },
      {
        method: "GET",
        path: "/api/platform/whatsapp-config/evolution/status",
        auth: "Sessão de PlatformUser · só master_admin",
        description: "Estado do pareamento da instância Evolution, usado pela tela para saber se o número já está conectado ou se ainda espera a leitura do QR.",
        response: `200
{ "data": { "instance": "tibe", "state": "open", "connected": true }, "meta": {} }`,
      },
    ],
  },
];
