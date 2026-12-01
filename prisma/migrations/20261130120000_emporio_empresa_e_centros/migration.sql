-- CreateEnum
CREATE TYPE "EmporioCostCenterType" AS ENUM ('despesa', 'receita');

-- CreateEnum
CREATE TYPE "EmporioCostBehavior" AS ENUM ('fixo', 'variavel');

-- CreateEnum
CREATE TYPE "EmporioCostNature" AS ENUM ('operacional', 'financeira');

-- CreateEnum
CREATE TYPE "EmporioCostCenterSystemKey" AS ENUM ('mercadorias', 'frete', 'taxas_cartao', 'antecipacao', 'diferenca_caixa_falta', 'devolucoes', 'tarifas_bancarias', 'a_classificar', 'vendas', 'acordo', 'diferenca_caixa_sobra', 'receitas_a_classificar');

-- AlterTable
ALTER TABLE "BankAccount" ADD COLUMN     "company_id" TEXT;

-- AlterTable
ALTER TABLE "Establishment" ADD COLUMN     "company_id" TEXT;

-- AlterTable
ALTER TABLE "FinancialEntry" ADD COLUMN     "emporio_cost_center_id" TEXT,
ADD COLUMN     "emporio_override_at" TIMESTAMP(3),
ADD COLUMN     "emporio_override_behavior" "EmporioCostBehavior",
ADD COLUMN     "emporio_override_by_user_id" TEXT,
ADD COLUMN     "emporio_override_cash" BOOLEAN,
ADD COLUMN     "emporio_override_nature" "EmporioCostNature",
ADD COLUMN     "emporio_override_reason" TEXT,
ADD COLUMN     "emporio_override_recurring" BOOLEAN;

-- AlterTable
ALTER TABLE "FixedExpenseTemplate" ADD COLUMN     "cost_center_id" TEXT;

-- AlterTable
ALTER TABLE "VariableExpenseRule" ADD COLUMN     "cost_center_id" TEXT;

-- CreateTable
CREATE TABLE "EmporioCompany" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "document" TEXT,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioCompany_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioCostCenter" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parent_id" TEXT,
    "sort_order" INTEGER NOT NULL,
    "type" "EmporioCostCenterType" NOT NULL,
    "system_key" "EmporioCostCenterSystemKey",
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioCostCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioCostCenterClassification" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "cost_center_id" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "behavior" "EmporioCostBehavior",
    "nature" "EmporioCostNature",
    "recurring" BOOLEAN,
    "cash" BOOLEAN,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioCostCenterClassification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioCompany_tenant_id_idx" ON "EmporioCompany"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioCompany_tenant_id_document_key" ON "EmporioCompany"("tenant_id", "document");

-- CreateIndex
CREATE INDEX "EmporioCostCenter_tenant_id_parent_id_sort_order_idx" ON "EmporioCostCenter"("tenant_id", "parent_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioCostCenter_tenant_id_code_key" ON "EmporioCostCenter"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioCostCenter_tenant_id_system_key_key" ON "EmporioCostCenter"("tenant_id", "system_key");

-- CreateIndex
CREATE INDEX "EmporioCostCenterClassification_tenant_id_idx" ON "EmporioCostCenterClassification"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioCostCenterClassification_cost_center_id_valid_from_key" ON "EmporioCostCenterClassification"("cost_center_id", "valid_from");

-- CreateIndex
CREATE INDEX "FinancialEntry_tenant_id_emporio_cost_center_id_idx" ON "FinancialEntry"("tenant_id", "emporio_cost_center_id");

-- AddForeignKey
ALTER TABLE "Establishment" ADD CONSTRAINT "Establishment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioCompany" ADD CONSTRAINT "EmporioCompany_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioCostCenter" ADD CONSTRAINT "EmporioCostCenter_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioCostCenter" ADD CONSTRAINT "EmporioCostCenter_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "EmporioCostCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioCostCenterClassification" ADD CONSTRAINT "EmporioCostCenterClassification_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioCostCenterClassification" ADD CONSTRAINT "EmporioCostCenterClassification_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "EmporioCostCenter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariableExpenseRule" ADD CONSTRAINT "VariableExpenseRule_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "EmporioCostCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedExpenseTemplate" ADD CONSTRAINT "FixedExpenseTemplate_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "EmporioCostCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_emporio_cost_center_id_fkey" FOREIGN KEY ("emporio_cost_center_id") REFERENCES "EmporioCostCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Preenchimento (Documento Mestre, spec 2026-11-30 §6.1 e §6.2): todo tenant
-- que tem ao menos uma loja ganha a empresa, a árvore de centros de custo e o
-- centro de cada lançamento do Empório. Idempotente por construção: só roda
-- sobre tabelas recém-criadas, e o ON CONFLICT cobre o contador.
-- ---------------------------------------------------------------------------

-- 1. Uma empresa por tenant com loja. Só CNPJ (14 dígitos, sem máscara) vira documento.
INSERT INTO "EmporioCompany" ("id", "tenant_id", "name", "document", "updated_at")
SELECT gen_random_uuid()::text, t."id", t."name",
       CASE WHEN length(regexp_replace(t."document", '\D', '', 'g')) = 14
            THEN regexp_replace(t."document", '\D', '', 'g') ELSE NULL END,
       CURRENT_TIMESTAMP
FROM "Tenant" t
WHERE EXISTS (SELECT 1 FROM "Establishment" e WHERE e."tenant_id" = t."id");

-- 2. Lojas e contas bancárias apontam para ela (mesmo quando o CNPJ da conta difere).
UPDATE "Establishment" e
SET "company_id" = c."id"
FROM "EmporioCompany" c
WHERE c."tenant_id" = e."tenant_id";

UPDATE "BankAccount" b
SET "company_id" = c."id"
FROM "EmporioCompany" c
WHERE c."tenant_id" = b."tenant_id";

-- 3a. As duas raízes (códigos 1 e 2 em cada tenant).
INSERT INTO "EmporioCostCenter" ("id", "tenant_id", "code", "name", "sort_order", "type", "updated_at")
SELECT gen_random_uuid()::text, c."tenant_id", r."code", r."name", r."code", r."type"::"EmporioCostCenterType", CURRENT_TIMESTAMP
FROM "EmporioCompany" c
CROSS JOIN (VALUES (1, 'Despesas', 'despesa'), (2, 'Receitas', 'receita')) AS r("code", "name", "type");

-- 3b. Um nó por chave de sistema, embaixo da raiz do tipo, na ordem do enum.
-- Código sequencial por tenant a partir de 3 (depois das raízes).
INSERT INTO "EmporioCostCenter" ("id", "tenant_id", "code", "name", "parent_id", "sort_order", "type", "system_key", "updated_at")
SELECT gen_random_uuid()::text, c."tenant_id",
       2 + row_number() OVER (PARTITION BY c."tenant_id" ORDER BY k."ord"),
       k."name", root."id",
       row_number() OVER (PARTITION BY c."tenant_id", k."type" ORDER BY k."ord"),
       k."type"::"EmporioCostCenterType", k."key"::"EmporioCostCenterSystemKey", CURRENT_TIMESTAMP
FROM "EmporioCompany" c
CROSS JOIN (VALUES
  (1,  'mercadorias',           'Mercadorias para revenda',          'despesa'),
  (2,  'frete',                 'Frete de entrega',                  'despesa'),
  (3,  'taxas_cartao',          'Taxas de cartão',                   'despesa'),
  (4,  'antecipacao',           'Antecipação de recebíveis',         'despesa'),
  (5,  'diferenca_caixa_falta', 'Diferença de caixa (falta)',        'despesa'),
  (6,  'devolucoes',            'Devoluções de vendas',              'despesa'),
  (7,  'tarifas_bancarias',     'Tarifas bancárias',                 'despesa'),
  (8,  'a_classificar',         'A classificar',                     'despesa'),
  (9,  'vendas',                'Vendas',                            'receita'),
  (10, 'acordo',                'Acordo de fiado',                   'receita'),
  (11, 'diferenca_caixa_sobra', 'Diferença de caixa (sobra)',        'receita'),
  (12, 'receitas_a_classificar','Receitas a classificar',            'receita')
) AS k("ord", "key", "name", "type")
JOIN "EmporioCostCenter" root
  ON root."tenant_id" = c."tenant_id" AND root."parent_id" IS NULL
 AND root."type" = k."type"::"EmporioCostCenterType";

-- 4. O contador: o próximo código nasce do maior já usado.
INSERT INTO "EmporioCounter" ("id", "tenant_id", "key", "value")
SELECT gen_random_uuid()::text, cc."tenant_id", 'centro_de_custo', max(cc."code")
FROM "EmporioCostCenter" cc
GROUP BY cc."tenant_id"
ON CONFLICT ("tenant_id", "key") DO NOTHING;

-- 5. O centro de cada lançamento do Empório, pelo par (categoria, tipo). O que
-- não casa vai para "A classificar" (despesa) ou "Receitas a classificar".
UPDATE "FinancialEntry" fe
SET "emporio_cost_center_id" = cc."id"
FROM "EmporioCostCenter" cc
WHERE fe."related_module" = 'emporio'
  AND cc."tenant_id" = fe."tenant_id"
  AND cc."system_key" = (CASE
    WHEN fe."entry_type" = 'expense' AND fe."category" = 'Mercadorias para revenda' THEN 'mercadorias'
    WHEN fe."entry_type" = 'expense' AND fe."category" = 'Frete de entrega' THEN 'frete'
    WHEN fe."entry_type" = 'expense' AND fe."category" = 'Taxas de cartão' THEN 'taxas_cartao'
    WHEN fe."entry_type" = 'expense' AND fe."category" = 'Antecipação de recebíveis' THEN 'antecipacao'
    WHEN fe."entry_type" = 'expense' AND fe."category" = 'Diferença de caixa' THEN 'diferenca_caixa_falta'
    WHEN fe."entry_type" = 'income'  AND fe."category" = 'Diferença de caixa' THEN 'diferenca_caixa_sobra'
    WHEN fe."entry_type" = 'expense' AND fe."category" = 'Devoluções de vendas do Empório' THEN 'devolucoes'
    WHEN fe."entry_type" = 'income'  AND fe."category" = 'Vendas do Empório' THEN 'vendas'
    WHEN fe."entry_type" = 'income'  AND fe."category" = 'Acordo de fiado' THEN 'acordo'
    WHEN fe."entry_type" = 'income' THEN 'receitas_a_classificar'
    ELSE 'a_classificar'
  END)::"EmporioCostCenterSystemKey";

-- 6. Modelos de despesa fixa e regras do Vendeu, Pagou: tudo em "A classificar".
UPDATE "FixedExpenseTemplate" f
SET "cost_center_id" = cc."id"
FROM "EmporioCostCenter" cc
WHERE cc."tenant_id" = f."tenant_id" AND cc."system_key" = 'a_classificar';

UPDATE "VariableExpenseRule" v
SET "cost_center_id" = cc."id"
FROM "EmporioCostCenter" cc
WHERE cc."tenant_id" = v."tenant_id" AND cc."system_key" = 'a_classificar';
