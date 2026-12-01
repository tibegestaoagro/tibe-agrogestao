-- Tarefa 10 da Entrega 2b-2 (dividas 5.34 e 5.35): a chave de operacao da liquidacao passa a levar o prefixo do tipo
-- ("pagar:" ou "receber:"), como o estorno ja levava "estorno:". A unique e por (tenant_id, operation_key), e a mesma
-- chave do cliente em pagar e em receber colidia e subia 500.
--
-- Migracao de DADOS, escrita a mao (nao sai do schema.prisma): so prefixa a linha cuja chave nao e nula e ainda nao
-- tem nenhum dos prefixos conhecidos, pelo tipo (kind). Rodar duas vezes nao muda nada.

UPDATE "EmporioSettlement"
SET "operation_key" = 'pagar:' || "operation_key"
WHERE "operation_key" IS NOT NULL
  AND "kind" = 'pagar'
  AND "operation_key" NOT LIKE 'estorno:%'
  AND "operation_key" NOT LIKE 'pagar:%'
  AND "operation_key" NOT LIKE 'receber:%';

UPDATE "EmporioSettlement"
SET "operation_key" = 'receber:' || "operation_key"
WHERE "operation_key" IS NOT NULL
  AND "kind" = 'receber'
  AND "operation_key" NOT LIKE 'estorno:%'
  AND "operation_key" NOT LIKE 'pagar:%'
  AND "operation_key" NOT LIKE 'receber:%';
