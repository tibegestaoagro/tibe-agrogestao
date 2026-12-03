-- CreateEnum
CREATE TYPE "EmporioOffsetKind" AS ENUM ('cliente_fornecedor', 'entre_empresas');

-- AlterTable
ALTER TABLE "EmporioSettlement" ADD COLUMN     "offset_id" TEXT;

-- CreateTable
CREATE TABLE "EmporioOffset" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" "EmporioOffsetKind" NOT NULL,
    "company_id" TEXT NOT NULL,
    "counterparty_company_id" TEXT,
    "customer_id" TEXT,
    "supplier_id" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "operation_key" TEXT,
    "reversed_at" TIMESTAMP(3),
    "reversal_reason" TEXT,
    "reversed_by_user_id" TEXT,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioOffset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioOffset_tenant_id_occurred_at_idx" ON "EmporioOffset"("tenant_id", "occurred_at");

-- CreateIndex
CREATE INDEX "EmporioOffset_company_id_idx" ON "EmporioOffset"("company_id");

-- CreateIndex
CREATE INDEX "EmporioOffset_customer_id_idx" ON "EmporioOffset"("customer_id");

-- CreateIndex
CREATE INDEX "EmporioOffset_supplier_id_idx" ON "EmporioOffset"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioOffset_tenant_id_number_key" ON "EmporioOffset"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioOffset_tenant_id_operation_key_key" ON "EmporioOffset"("tenant_id", "operation_key");

-- CreateIndex
CREATE INDEX "EmporioSettlement_offset_id_idx" ON "EmporioSettlement"("offset_id");

-- AddForeignKey
ALTER TABLE "EmporioSettlement" ADD CONSTRAINT "EmporioSettlement_offset_id_fkey" FOREIGN KEY ("offset_id") REFERENCES "EmporioOffset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_counterparty_company_id_fkey" FOREIGN KEY ("counterparty_company_id") REFERENCES "EmporioCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "EmporioCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "EmporioSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_reversed_by_user_id_fkey" FOREIGN KEY ("reversed_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Entrega 4c-2 (C78): CHECK que o schema.prisma não representa. O encontro entre
-- cliente e fornecedor exige os dois e nenhuma contraparte; o encontro entre
-- empresas exige uma contraparte diferente da empresa e nem cliente nem fornecedor.
ALTER TABLE "EmporioOffset" ADD CONSTRAINT "EmporioOffset_lados" CHECK (
  ("kind" = 'cliente_fornecedor'
    AND "customer_id" IS NOT NULL
    AND "supplier_id" IS NOT NULL
    AND "counterparty_company_id" IS NULL)
  OR ("kind" = 'entre_empresas'
    AND "counterparty_company_id" IS NOT NULL
    AND "counterparty_company_id" <> "company_id"
    AND "customer_id" IS NULL
    AND "supplier_id" IS NULL)
);
