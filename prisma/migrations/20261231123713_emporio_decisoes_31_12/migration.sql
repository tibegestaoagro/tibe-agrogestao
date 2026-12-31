-- AlterTable
ALTER TABLE "CardAcquirer" ADD COLUMN     "bank_account_id" TEXT;

-- AlterTable
ALTER TABLE "EmporioCreditAgreement" ADD COLUMN     "undone_origins" JSONB;

-- AddForeignKey
ALTER TABLE "CardAcquirer" ADD CONSTRAINT "CardAcquirer_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
