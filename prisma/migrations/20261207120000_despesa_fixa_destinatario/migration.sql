-- AlterTable
ALTER TABLE "FixedExpenseTemplate" ADD COLUMN     "supplier_id" TEXT;

-- CreateIndex
CREATE INDEX "FixedExpenseTemplate_supplier_id_idx" ON "FixedExpenseTemplate"("supplier_id");

-- AddForeignKey
ALTER TABLE "FixedExpenseTemplate" ADD CONSTRAINT "FixedExpenseTemplate_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "EmporioSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
