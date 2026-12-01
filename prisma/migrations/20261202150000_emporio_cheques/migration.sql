-- Entrega 3 (cheques) do Documento Mestre do Empório.

-- AlterEnum
ALTER TYPE "EmporioCheckStatus" ADD VALUE 'reapresentado';
ALTER TYPE "EmporioCheckStatus" ADD VALUE 'repassado';

-- AlterTable
ALTER TABLE "EmporioCheck" ADD COLUMN     "account" TEXT,
ADD COLUMN     "agency" TEXT,
ADD COLUMN     "holder_document" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "passed_at" TIMESTAMP(3),
ADD COLUMN     "passed_payment_id" TEXT,
ADD COLUMN     "represent_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "represented_at" TIMESTAMP(3),
ADD COLUMN     "settlement_id" TEXT,
ADD COLUMN     "supplier_id" TEXT,
ALTER COLUMN "sale_id" DROP NOT NULL,
ALTER COLUMN "sale_payment_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "FinancialPayment" ADD COLUMN     "emporio_check_id" TEXT;

-- CreateIndex
CREATE INDEX "EmporioCheck_tenant_id_supplier_id_idx" ON "EmporioCheck"("tenant_id", "supplier_id");

-- CreateIndex
CREATE INDEX "EmporioCheck_settlement_id_idx" ON "EmporioCheck"("settlement_id");

-- CreateIndex
CREATE INDEX "EmporioCheck_passed_payment_id_idx" ON "EmporioCheck"("passed_payment_id");

-- CreateIndex
CREATE INDEX "FinancialPayment_emporio_check_id_idx" ON "FinancialPayment"("emporio_check_id");

-- AddForeignKey
ALTER TABLE "EmporioCheck" ADD CONSTRAINT "EmporioCheck_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "EmporioSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioCheck" ADD CONSTRAINT "EmporioCheck_passed_payment_id_fkey" FOREIGN KEY ("passed_payment_id") REFERENCES "FinancialPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioCheck" ADD CONSTRAINT "EmporioCheck_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "EmporioSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialPayment" ADD CONSTRAINT "FinancialPayment_emporio_check_id_fkey" FOREIGN KEY ("emporio_check_id") REFERENCES "EmporioCheck"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- O cheque sempre nasce de uma venda ou de uma liquidação do fiado (escrito à mão: o Prisma não representa CHECK).
ALTER TABLE "EmporioCheck" ADD CONSTRAINT "EmporioCheck_origem_check" CHECK ("sale_payment_id" IS NOT NULL OR "settlement_id" IS NOT NULL);
