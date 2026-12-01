-- AlterTable
ALTER TABLE "FinancialPayment" ADD COLUMN     "discount_amount" DECIMAL(14,2),
ADD COLUMN     "discount_reason" TEXT,
ADD COLUMN     "fine_amount" DECIMAL(14,2),
ADD COLUMN     "interest_amount" DECIMAL(14,2),
ADD COLUMN     "other_charges_amount" DECIMAL(14,2);
