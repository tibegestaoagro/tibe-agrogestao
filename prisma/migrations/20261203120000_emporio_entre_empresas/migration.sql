-- Os dois valores novos de "EmporioCostCenterSystemKey" entram na migração
-- anterior (20261203115900_emporio_entre_empresas_enum), já confirmados antes
-- do preenchimento dos nós de sistema que está no fim deste arquivo.

-- AlterTable
ALTER TABLE "FinancialEntry" ADD COLUMN     "emporio_cash_transfer_id" TEXT,
ADD COLUMN     "emporio_company_id" TEXT,
ADD COLUMN     "emporio_counterparty_company_id" TEXT,
ADD COLUMN     "emporio_mirror_entry_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEntry_emporio_mirror_entry_id_key" ON "FinancialEntry"("emporio_mirror_entry_id");

-- CreateIndex
CREATE INDEX "FinancialEntry_tenant_id_emporio_company_id_idx" ON "FinancialEntry"("tenant_id", "emporio_company_id");

-- CreateIndex
CREATE INDEX "FinancialEntry_tenant_id_emporio_cash_transfer_id_idx" ON "FinancialEntry"("tenant_id", "emporio_cash_transfer_id");

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_emporio_company_id_fkey" FOREIGN KEY ("emporio_company_id") REFERENCES "EmporioCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_emporio_counterparty_company_id_fkey" FOREIGN KEY ("emporio_counterparty_company_id") REFERENCES "EmporioCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_emporio_cash_transfer_id_fkey" FOREIGN KEY ("emporio_cash_transfer_id") REFERENCES "CashTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_emporio_mirror_entry_id_fkey" FOREIGN KEY ("emporio_mirror_entry_id") REFERENCES "FinancialEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Entrega 4c-1 (C54): CHECK que o schema.prisma não representa. Uma contraparte
-- só existe com empresa própria, diferente dela, e sem loja (o título espelho
-- é da empresa, não de um estabelecimento).
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_entre_empresas" CHECK (
  "emporio_counterparty_company_id" IS NULL
  OR ("emporio_company_id" IS NOT NULL
      AND "emporio_company_id" <> "emporio_counterparty_company_id"
      AND "establishment_id" IS NULL)
);

-- ---------------------------------------------------------------------------
-- Preenchimento: os dois nós de sistema novos para as contas que já têm a
-- árvore (mesmo padrão da 20261130120000). Embaixo da raiz do tipo, com o
-- próximo código da conta e a próxima ordem entre os irmãos. Idempotente: só
-- insere onde a chave ainda não existe. Não cria classificação por vigência,
-- como a migração anterior também não criou para nenhum nó.
-- ---------------------------------------------------------------------------
INSERT INTO "EmporioCostCenter" ("id", "tenant_id", "code", "name", "parent_id", "sort_order", "type", "system_key", "updated_at")
SELECT gen_random_uuid()::text, t."tenant_id",
       t."max_code" + row_number() OVER (PARTITION BY t."tenant_id" ORDER BY k."ord"),
       k."name", root."id",
       COALESCE((SELECT max(s."sort_order") FROM "EmporioCostCenter" s
                 WHERE s."tenant_id" = t."tenant_id" AND s."parent_id" = root."id"), 0) + 1,
       k."type"::"EmporioCostCenterType", k."key"::"EmporioCostCenterSystemKey", CURRENT_TIMESTAMP
FROM (SELECT cc."tenant_id", max(cc."code") AS "max_code" FROM "EmporioCostCenter" cc GROUP BY cc."tenant_id") t
CROSS JOIN (VALUES
  (1, 'entre_empresas_receber', 'Entre empresas (a receber)', 'receita'),
  (2, 'entre_empresas_pagar',   'Entre empresas (a pagar)',   'despesa')
) AS k("ord", "key", "name", "type")
JOIN "EmporioCostCenter" root
  ON root."tenant_id" = t."tenant_id" AND root."parent_id" IS NULL
 AND root."type" = k."type"::"EmporioCostCenterType"
WHERE NOT EXISTS (
  SELECT 1 FROM "EmporioCostCenter" e
  WHERE e."tenant_id" = t."tenant_id" AND e."system_key" = k."key"::"EmporioCostCenterSystemKey"
);

-- O contador acompanha o maior código usado.
UPDATE "EmporioCounter" c
SET "value" = m."max_code"
FROM (SELECT "tenant_id", max("code") AS "max_code" FROM "EmporioCostCenter" GROUP BY "tenant_id") m
WHERE c."tenant_id" = m."tenant_id" AND c."key" = 'centro_de_custo' AND c."value" < m."max_code";
