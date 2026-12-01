-- Entrega 2a do Documento Mestre: liquidacao e estorno. Sem preenchimento:
-- as baixas antigas ficam com settlement_id nulo. Nenhum CHECK existente
-- (CashMovement_amount_positive, CashMovement_exactly_one_place) e tocado.

-- CreateEnum
CREATE TYPE "EmporioSettlementKind" AS ENUM ('receber', 'pagar');

-- AlterEnum
ALTER TYPE "CashMovementOrigin" ADD VALUE 'estorno_baixa';

-- AlterTable
ALTER TABLE "CashMovement" ADD COLUMN     "reverses_movement_id" TEXT;

-- AlterTable
ALTER TABLE "FinancialPayment" ADD COLUMN     "reversal_reason" TEXT,
ADD COLUMN     "reversed_at" TIMESTAMP(3),
ADD COLUMN     "reverses_payment_id" TEXT,
ADD COLUMN     "settlement_id" TEXT;

-- CreateTable
CREATE TABLE "EmporioSettlement" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "kind" "EmporioSettlementKind" NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "operation_key" TEXT,
    "created_by_user_id" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioSettlement_tenant_id_occurred_at_idx" ON "EmporioSettlement"("tenant_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioSettlement_tenant_id_operation_key_key" ON "EmporioSettlement"("tenant_id", "operation_key");

-- CreateIndex
CREATE INDEX "CashMovement_reverses_movement_id_idx" ON "CashMovement"("reverses_movement_id");

-- CreateIndex
CREATE INDEX "FinancialPayment_settlement_id_idx" ON "FinancialPayment"("settlement_id");

-- CreateIndex
CREATE INDEX "FinancialPayment_reverses_payment_id_idx" ON "FinancialPayment"("reverses_payment_id");

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_reverses_movement_id_fkey" FOREIGN KEY ("reverses_movement_id") REFERENCES "CashMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialPayment" ADD CONSTRAINT "FinancialPayment_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "EmporioSettlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialPayment" ADD CONSTRAINT "FinancialPayment_reverses_payment_id_fkey" FOREIGN KEY ("reverses_payment_id") REFERENCES "FinancialPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSettlement" ADD CONSTRAINT "EmporioSettlement_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
