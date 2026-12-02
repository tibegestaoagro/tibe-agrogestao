-- AlterTable
ALTER TABLE "CashTransfer" ADD COLUMN     "fee_entry_id" TEXT,
ADD COLUMN     "receipt_ref" TEXT,
ADD COLUMN     "reversed_at" TIMESTAMP(3),
ADD COLUMN     "reversed_by_user_id" TEXT,
ADD COLUMN     "reversed_operation_key" TEXT,
ADD COLUMN     "reversed_reason" TEXT;

-- CreateTable
CREATE TABLE "EmporioBankLimit" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "bank_account_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "monthly_rate" DECIMAL(7,4),
    "notes" TEXT,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioBankLimit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioBankLimit_tenant_id_bank_account_id_idx" ON "EmporioBankLimit"("tenant_id", "bank_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "CashTransfer_tenant_id_reversed_operation_key_key" ON "CashTransfer"("tenant_id", "reversed_operation_key");

-- CreateIndex
CREATE INDEX "CashTransfer_fee_entry_id_idx" ON "CashTransfer"("fee_entry_id");

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_fee_entry_id_fkey" FOREIGN KEY ("fee_entry_id") REFERENCES "FinancialEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankLimit" ADD CONSTRAINT "EmporioBankLimit_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankLimit" ADD CONSTRAINT "EmporioBankLimit_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECKs escritos a mao (o Prisma nao os representa)
ALTER TABLE "EmporioBankLimit" ADD CONSTRAINT "EmporioBankLimit_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "EmporioBankLimit" ADD CONSTRAINT "EmporioBankLimit_vigencia" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on");
