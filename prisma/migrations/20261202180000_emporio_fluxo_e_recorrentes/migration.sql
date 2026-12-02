-- CreateEnum
CREATE TYPE "FixedExpenseKind" AS ENUM ('pagar', 'receber');

-- AlterTable
ALTER TABLE "FixedExpenseTemplate" ADD COLUMN     "advance_months" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "customer_id" TEXT,
ADD COLUMN     "kind" "FixedExpenseKind" NOT NULL DEFAULT 'pagar',
ADD COLUMN     "other_name" TEXT;

-- CreateTable
CREATE TABLE "FixedExpenseAmountChange" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "effective_from" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FixedExpenseAmountChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FixedExpenseAmountChange_tenant_id_idx" ON "FixedExpenseAmountChange"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "FixedExpenseAmountChange_template_id_effective_from_key" ON "FixedExpenseAmountChange"("template_id", "effective_from");

-- CreateIndex
CREATE INDEX "FixedExpenseTemplate_customer_id_idx" ON "FixedExpenseTemplate"("customer_id");

-- AddForeignKey
ALTER TABLE "FixedExpenseTemplate" ADD CONSTRAINT "FixedExpenseTemplate_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "EmporioCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedExpenseAmountChange" ADD CONSTRAINT "FixedExpenseAmountChange_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedExpenseAmountChange" ADD CONSTRAINT "FixedExpenseAmountChange_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "FixedExpenseTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECKs (à mão: o Prisma não os representa)
ALTER TABLE "FixedExpenseTemplate" ADD CONSTRAINT "FixedExpenseTemplate_advance_months_range" CHECK ("advance_months" BETWEEN 0 AND 12);

ALTER TABLE "FixedExpenseTemplate" ADD CONSTRAINT "FixedExpenseTemplate_receber_tem_devedor" CHECK ("kind" = 'pagar' OR "customer_id" IS NOT NULL OR "other_name" IS NOT NULL);

ALTER TABLE "FixedExpenseAmountChange" ADD CONSTRAINT "FixedExpenseAmountChange_amount_positive" CHECK ("amount" > 0);
