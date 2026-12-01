-- AlterTable
ALTER TABLE "EmporioPaymentRequest" ADD COLUMN     "pay_input" JSONB;

-- AlterTable
ALTER TABLE "FinancialEntry" ADD COLUMN     "emporio_direct" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emporio_document" TEXT,
ADD COLUMN     "emporio_installment_no" INTEGER,
ADD COLUMN     "emporio_issued_on" DATE,
ADD COLUMN     "emporio_title_group_id" TEXT,
ADD COLUMN     "expected_on" DATE;

-- CreateIndex
CREATE INDEX "FinancialEntry_tenant_id_emporio_title_group_id_idx" ON "FinancialEntry"("tenant_id", "emporio_title_group_id");
