-- AlterTable
ALTER TABLE "CashHandover" ADD COLUMN     "undone_at" TIMESTAMP(3),
ADD COLUMN     "undone_by_user_id" TEXT;

-- AlterTable
ALTER TABLE "EmporioSettings" ADD COLUMN     "main_establishment_id" TEXT;

-- AlterTable
ALTER TABLE "Establishment" ADD COLUMN     "handover_confirmation_required" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ProductCategory" ADD COLUMN     "origin_name" TEXT;

-- CreateTable
CREATE TABLE "EmporioBankAccountStore" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "bank_account_id" TEXT NOT NULL,
    "establishment_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioBankAccountStore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioBankAccountStore_tenant_id_idx" ON "EmporioBankAccountStore"("tenant_id");

-- CreateIndex
CREATE INDEX "EmporioBankAccountStore_establishment_id_idx" ON "EmporioBankAccountStore"("establishment_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioBankAccountStore_bank_account_id_establishment_id_key" ON "EmporioBankAccountStore"("bank_account_id", "establishment_id");

-- AddForeignKey
ALTER TABLE "EmporioBankAccountStore" ADD CONSTRAINT "EmporioBankAccountStore_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankAccountStore" ADD CONSTRAINT "EmporioBankAccountStore_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankAccountStore" ADD CONSTRAINT "EmporioBankAccountStore_establishment_id_fkey" FOREIGN KEY ("establishment_id") REFERENCES "Establishment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSettings" ADD CONSTRAINT "EmporioSettings_main_establishment_id_fkey" FOREIGN KEY ("main_establishment_id") REFERENCES "Establishment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
