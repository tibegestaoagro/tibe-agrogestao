-- CreateEnum
CREATE TYPE "EmporioInvoiceItemDestination" AS ENUM ('mercadoria', 'despesa', 'bonificacao');

-- AlterTable
ALTER TABLE "EmporioReceivedInvoice" ADD COLUMN     "establishment_id" TEXT,
ADD COLUMN     "launched_at" TIMESTAMP(3),
ADD COLUMN     "launched_by_id" TEXT,
ADD COLUMN     "purchase_id" TEXT;

-- AlterTable
ALTER TABLE "EmporioReceivedInvoiceItem" ADD COLUMN     "cost_center_id" TEXT,
ADD COLUMN     "destination" "EmporioInvoiceItemDestination",
ADD COLUMN     "emporio_product_id" TEXT,
ADD COLUMN     "presentation_id" TEXT;

-- CreateTable
CREATE TABLE "EmporioReceivedInvoiceEntry" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "financial_entry_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioReceivedInvoiceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioSupplierItemLink" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "supplier_code" TEXT NOT NULL,
    "destination" "EmporioInvoiceItemDestination" NOT NULL,
    "emporio_product_id" TEXT,
    "presentation_id" TEXT,
    "cost_center_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioSupplierItemLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmporioReceivedInvoiceEntry_financial_entry_id_key" ON "EmporioReceivedInvoiceEntry"("financial_entry_id");

-- CreateIndex
CREATE INDEX "EmporioReceivedInvoiceEntry_tenant_id_idx" ON "EmporioReceivedInvoiceEntry"("tenant_id");

-- CreateIndex
CREATE INDEX "EmporioReceivedInvoiceEntry_invoice_id_idx" ON "EmporioReceivedInvoiceEntry"("invoice_id");

-- CreateIndex
CREATE INDEX "EmporioSupplierItemLink_tenant_id_idx" ON "EmporioSupplierItemLink"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioSupplierItemLink_tenant_id_supplier_id_supplier_code_key" ON "EmporioSupplierItemLink"("tenant_id", "supplier_id", "supplier_code");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioReceivedInvoice_purchase_id_key" ON "EmporioReceivedInvoice"("purchase_id");

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_establishment_id_fkey" FOREIGN KEY ("establishment_id") REFERENCES "Establishment"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "EmporioPurchase"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_launched_by_id_fkey" FOREIGN KEY ("launched_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceItem" ADD CONSTRAINT "EmporioReceivedInvoiceItem_emporio_product_id_fkey" FOREIGN KEY ("emporio_product_id") REFERENCES "EmporioProduct"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceItem" ADD CONSTRAINT "EmporioReceivedInvoiceItem_presentation_id_fkey" FOREIGN KEY ("presentation_id") REFERENCES "ProductPresentation"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceItem" ADD CONSTRAINT "EmporioReceivedInvoiceItem_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "EmporioCostCenter"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceEntry" ADD CONSTRAINT "EmporioReceivedInvoiceEntry_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceEntry" ADD CONSTRAINT "EmporioReceivedInvoiceEntry_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "EmporioReceivedInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceEntry" ADD CONSTRAINT "EmporioReceivedInvoiceEntry_financial_entry_id_fkey" FOREIGN KEY ("financial_entry_id") REFERENCES "FinancialEntry"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSupplierItemLink" ADD CONSTRAINT "EmporioSupplierItemLink_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSupplierItemLink" ADD CONSTRAINT "EmporioSupplierItemLink_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "EmporioSupplier"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSupplierItemLink" ADD CONSTRAINT "EmporioSupplierItemLink_emporio_product_id_fkey" FOREIGN KEY ("emporio_product_id") REFERENCES "EmporioProduct"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSupplierItemLink" ADD CONSTRAINT "EmporioSupplierItemLink_presentation_id_fkey" FOREIGN KEY ("presentation_id") REFERENCES "ProductPresentation"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioSupplierItemLink" ADD CONSTRAINT "EmporioSupplierItemLink_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "EmporioCostCenter"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

