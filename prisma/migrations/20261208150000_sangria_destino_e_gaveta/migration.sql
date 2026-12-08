-- AlterTable
ALTER TABLE "CashHandover" ADD COLUMN     "bank_account_id" TEXT;

-- AlterTable
ALTER TABLE "CashTransfer" ADD COLUMN     "from_cash_register_id" TEXT,
ADD COLUMN     "to_cash_register_id" TEXT;

-- CreateIndex
CREATE INDEX "CashHandover_tenant_id_bank_account_id_idx" ON "CashHandover"("tenant_id", "bank_account_id");

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_from_cash_register_id_fkey" FOREIGN KEY ("from_cash_register_id") REFERENCES "CashRegister"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_to_cash_register_id_fkey" FOREIGN KEY ("to_cash_register_id") REFERENCES "CashRegister"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
