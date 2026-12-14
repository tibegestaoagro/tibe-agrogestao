-- AlterEnum
ALTER TYPE "CashMovementOrigin" ADD VALUE 'pagamento_comissao';

-- AlterTable
ALTER TABLE "CashMovement" ADD COLUMN     "seller_payment_id" TEXT;

-- AlterTable
ALTER TABLE "EmporioQuote" ADD COLUMN     "seller_id" TEXT;

-- AlterTable
ALTER TABLE "EmporioSale" ADD COLUMN     "seller_commission" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "seller_commission_pct" DECIMAL(5,2),
ADD COLUMN     "seller_id" TEXT;

-- AlterTable
ALTER TABLE "EmporioSaleReturn" ADD COLUMN     "seller_commission" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "EmporioSeller" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "document" TEXT,
    "notes" TEXT,
    "commission_pct" DECIMAL(5,2),
    "user_id" TEXT,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioSeller_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioSellerPayment" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "establishment_id" TEXT,
    "bank_account_id" TEXT,
    "cash_register_id" TEXT,
    "cash_session_id" TEXT,
    "notes" TEXT,
    "operation_key" TEXT NOT NULL,
    "created_by_user_id" TEXT,
    "canceled_at" TIMESTAMP(3),
    "canceled_by_user_id" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioSellerPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioSeller_tenant_id_idx" ON "EmporioSeller"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioSeller_tenant_id_user_id_key" ON "EmporioSeller"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "EmporioSellerPayment_tenant_id_idx" ON "EmporioSellerPayment"("tenant_id");

-- CreateIndex
CREATE INDEX "EmporioSellerPayment_tenant_id_seller_id_idx" ON "EmporioSellerPayment"("tenant_id", "seller_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioSellerPayment_tenant_id_operation_key_key" ON "EmporioSellerPayment"("tenant_id", "operation_key");

-- CreateIndex
CREATE INDEX "CashMovement_tenant_id_seller_payment_id_idx" ON "CashMovement"("tenant_id", "seller_payment_id");

-- CreateIndex
CREATE INDEX "EmporioSale_tenant_id_seller_id_sold_at_idx" ON "EmporioSale"("tenant_id", "seller_id", "sold_at");

-- AddForeignKey
ALTER TABLE "EmporioSale" ADD CONSTRAINT "EmporioSale_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "EmporioSeller"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioQuote" ADD CONSTRAINT "EmporioQuote_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "EmporioSeller"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_seller_payment_id_fkey" FOREIGN KEY ("seller_payment_id") REFERENCES "EmporioSellerPayment"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSeller" ADD CONSTRAINT "EmporioSeller_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSeller" ADD CONSTRAINT "EmporioSeller_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSellerPayment" ADD CONSTRAINT "EmporioSellerPayment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSellerPayment" ADD CONSTRAINT "EmporioSellerPayment_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "EmporioSeller"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSellerPayment" ADD CONSTRAINT "EmporioSellerPayment_establishment_id_fkey" FOREIGN KEY ("establishment_id") REFERENCES "Establishment"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSellerPayment" ADD CONSTRAINT "EmporioSellerPayment_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- Dados (Q491, spec 11.3): um vendedor, sem percentual, para cada usuario que ja aparece
-- como vendedor em venda ou orcamento, e para cada usuario ativo que hoje pode vender
-- (dono, ou funcao gerente_geral, gestor, vendedor) nas contas com o Emporio ligado.
INSERT INTO "EmporioSeller" ("id", "tenant_id", "name", "user_id", "created_at", "updated_at")
SELECT 'sel_' || md5(u."tenant_id" || u."id"), u."tenant_id", u."name", u."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User" u
WHERE u."id" IN (
        SELECT s."seller_user_id" FROM "EmporioSale" s WHERE s."seller_user_id" IS NOT NULL
        UNION
        SELECT q."seller_user_id" FROM "EmporioQuote" q WHERE q."seller_user_id" IS NOT NULL
    )
   OR (
        u."active" = true
        AND (u."role" = 'OWNER' OR u."emporio_role" IN ('gerente_geral', 'gestor', 'vendedor'))
        AND EXISTS (
            SELECT 1 FROM "TenantFeature" f
            WHERE f."tenant_id" = u."tenant_id" AND f."feature_key" = 'emporio' AND f."enabled" = true
        )
    )
ON CONFLICT ("tenant_id", "user_id") DO NOTHING;

UPDATE "EmporioSale" s
SET "seller_id" = sl."id"
FROM "EmporioSeller" sl
WHERE s."seller_user_id" IS NOT NULL AND sl."tenant_id" = s."tenant_id" AND sl."user_id" = s."seller_user_id";

UPDATE "EmporioQuote" q
SET "seller_id" = sl."id"
FROM "EmporioSeller" sl
WHERE q."seller_user_id" IS NOT NULL AND sl."tenant_id" = q."tenant_id" AND sl."user_id" = q."seller_user_id";
