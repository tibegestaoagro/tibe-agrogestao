-- CreateEnum
CREATE TYPE "EmporioChargeSide" AS ENUM ('receber', 'pagar');

-- AlterTable
ALTER TABLE "FinancialPayment" ADD COLUMN     "charges_days_late" INTEGER,
ADD COLUMN     "charges_rule_source" TEXT,
ADD COLUMN     "charges_waiver_reason" TEXT,
ADD COLUMN     "fine_calculated_amount" DECIMAL(14,2),
ADD COLUMN     "interest_calculated_amount" DECIMAL(14,2);

-- CreateTable
CREATE TABLE "EmporioChargeRule" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "side" "EmporioChargeSide" NOT NULL,
    "company_id" TEXT,
    "customer_id" TEXT,
    "supplier_id" TEXT,
    "entry_id" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "fine_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "interest_month_pct" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "grace_days" INTEGER NOT NULL DEFAULT 0,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioChargeRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioChargeRule_tenant_id_idx" ON "EmporioChargeRule"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioChargeRule_tenant_id_company_id_side_key" ON "EmporioChargeRule"("tenant_id", "company_id", "side");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioChargeRule_tenant_id_customer_id_key" ON "EmporioChargeRule"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioChargeRule_tenant_id_supplier_id_key" ON "EmporioChargeRule"("tenant_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioChargeRule_tenant_id_entry_id_key" ON "EmporioChargeRule"("tenant_id", "entry_id");

-- AddForeignKey
ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "EmporioCustomer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "EmporioSupplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "FinancialEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_updated_by_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Entrega 4c-3 (C92): CHECK que o schema.prisma não representa. A regra tem
-- exatamente um alvo; cliente só vale ao receber e fornecedor só ao pagar; as
-- faixas barram valor absurdo. Nenhuma linha é criada: nenhuma taxa é presumida.
ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_um_alvo" CHECK (
  (("company_id" IS NOT NULL)::int
    + ("customer_id" IS NOT NULL)::int
    + ("supplier_id" IS NOT NULL)::int
    + ("entry_id" IS NOT NULL)::int) = 1
);

ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_lado" CHECK (
  ("customer_id" IS NULL OR "side" = 'receber')
  AND ("supplier_id" IS NULL OR "side" = 'pagar')
);

ALTER TABLE "EmporioChargeRule" ADD CONSTRAINT "EmporioChargeRule_faixas" CHECK (
  "fine_pct" >= 0 AND "fine_pct" <= 100
  AND "interest_month_pct" >= 0 AND "interest_month_pct" <= 100
  AND "grace_days" >= 0 AND "grace_days" <= 365
);
