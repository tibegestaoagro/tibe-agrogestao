-- CreateEnum
CREATE TYPE "EmporioPaymentMethodKind" AS ENUM ('debito', 'credito', 'outro');

-- AlterTable
ALTER TABLE "EmporioSalePayment" ADD COLUMN     "payment_method_id" TEXT;

-- CreateTable
CREATE TABLE "EmporioPaymentMethod" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "EmporioPaymentMethodKind" NOT NULL,
    "acquirer_id" TEXT,
    "bank_account_id" TEXT,
    "days" INTEGER NOT NULL DEFAULT 1,
    "installments_enabled" BOOLEAN NOT NULL DEFAULT false,
    "all_establishments" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "seed_key" TEXT,
    "archived_at" TIMESTAMP(3),
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioPaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioPaymentMethodFee" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "method_id" TEXT NOT NULL,
    "installments" INTEGER NOT NULL,
    "fee_pct" DECIMAL(5,2) NOT NULL,
    "fee_fixed" DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "EmporioPaymentMethodFee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioPaymentMethodEstablishment" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "method_id" TEXT NOT NULL,
    "establishment_id" TEXT NOT NULL,

    CONSTRAINT "EmporioPaymentMethodEstablishment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioPaymentMethod_tenant_id_enabled_archived_at_idx" ON "EmporioPaymentMethod"("tenant_id", "enabled", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioPaymentMethod_tenant_id_name_key" ON "EmporioPaymentMethod"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioPaymentMethod_tenant_id_seed_key_key" ON "EmporioPaymentMethod"("tenant_id", "seed_key");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioPaymentMethodFee_method_id_installments_key" ON "EmporioPaymentMethodFee"("method_id", "installments");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioPaymentMethodEstablishment_method_id_establishment_i_key" ON "EmporioPaymentMethodEstablishment"("method_id", "establishment_id");

-- CreateIndex
CREATE INDEX "EmporioSalePayment_tenant_id_payment_method_id_idx" ON "EmporioSalePayment"("tenant_id", "payment_method_id");

-- AddForeignKey
ALTER TABLE "EmporioSalePayment" ADD CONSTRAINT "EmporioSalePayment_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "EmporioPaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethod" ADD CONSTRAINT "EmporioPaymentMethod_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethod" ADD CONSTRAINT "EmporioPaymentMethod_acquirer_id_fkey" FOREIGN KEY ("acquirer_id") REFERENCES "CardAcquirer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethod" ADD CONSTRAINT "EmporioPaymentMethod_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethodFee" ADD CONSTRAINT "EmporioPaymentMethodFee_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethodFee" ADD CONSTRAINT "EmporioPaymentMethodFee_method_id_fkey" FOREIGN KEY ("method_id") REFERENCES "EmporioPaymentMethod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethodEstablishment" ADD CONSTRAINT "EmporioPaymentMethodEstablishment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethodEstablishment" ADD CONSTRAINT "EmporioPaymentMethodEstablishment_method_id_fkey" FOREIGN KEY ("method_id") REFERENCES "EmporioPaymentMethod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPaymentMethodEstablishment" ADD CONSTRAINT "EmporioPaymentMethodEstablishment_establishment_id_fkey" FOREIGN KEY ("establishment_id") REFERENCES "Establishment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

