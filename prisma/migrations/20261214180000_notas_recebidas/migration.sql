-- CreateEnum
CREATE TYPE "EmporioReceivedInvoiceStatus" AS ENUM ('pendente', 'lancada', 'descartada');

-- CreateTable
CREATE TABLE "EmporioReceivedInvoice" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "access_key" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "series" INTEGER NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL,
    "authorized_at" TIMESTAMP(3),
    "protocol" TEXT NOT NULL,
    "emitter_document" TEXT NOT NULL,
    "emitter_name" TEXT NOT NULL,
    "recipient_document" TEXT NOT NULL,
    "total_products" DECIMAL(14,2) NOT NULL,
    "total_freight" DECIMAL(14,2) NOT NULL,
    "total_insurance" DECIMAL(14,2) NOT NULL,
    "total_discount" DECIMAL(14,2) NOT NULL,
    "total_other" DECIMAL(14,2) NOT NULL,
    "total_ipi" DECIMAL(14,2) NOT NULL,
    "total_icms_st" DECIMAL(14,2) NOT NULL,
    "total_invoice" DECIMAL(14,2) NOT NULL,
    "status" "EmporioReceivedInvoiceStatus" NOT NULL DEFAULT 'pendente',
    "discard_reason" TEXT,
    "discarded_at" TIMESTAMP(3),
    "discarded_by_id" TEXT,
    "imported_by_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "xml" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioReceivedInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioReceivedInvoiceItem" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "item_number" INTEGER NOT NULL,
    "supplier_code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "ean" TEXT,
    "ncm" TEXT,
    "cfop" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(15,4) NOT NULL,
    "unit_price" DECIMAL(21,10) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "freight" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "insurance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "other" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "ipi" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "icms_st" DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "EmporioReceivedInvoiceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioReceivedInvoiceInstallment" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "EmporioReceivedInvoiceInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioReceivedInvoice_tenant_id_status_issued_at_idx" ON "EmporioReceivedInvoice"("tenant_id", "status", "issued_at");

-- CreateIndex
CREATE INDEX "EmporioReceivedInvoice_tenant_id_supplier_id_idx" ON "EmporioReceivedInvoice"("tenant_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioReceivedInvoice_tenant_id_access_key_key" ON "EmporioReceivedInvoice"("tenant_id", "access_key");

-- CreateIndex
CREATE INDEX "EmporioReceivedInvoiceItem_tenant_id_idx" ON "EmporioReceivedInvoiceItem"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioReceivedInvoiceItem_invoice_id_item_number_key" ON "EmporioReceivedInvoiceItem"("invoice_id", "item_number");

-- CreateIndex
CREATE INDEX "EmporioReceivedInvoiceInstallment_tenant_id_idx" ON "EmporioReceivedInvoiceInstallment"("tenant_id");

-- CreateIndex
CREATE INDEX "EmporioReceivedInvoiceInstallment_invoice_id_idx" ON "EmporioReceivedInvoiceInstallment"("invoice_id");

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "EmporioSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_discarded_by_id_fkey" FOREIGN KEY ("discarded_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_imported_by_id_fkey" FOREIGN KEY ("imported_by_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceItem" ADD CONSTRAINT "EmporioReceivedInvoiceItem_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceItem" ADD CONSTRAINT "EmporioReceivedInvoiceItem_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "EmporioReceivedInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceInstallment" ADD CONSTRAINT "EmporioReceivedInvoiceInstallment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoiceInstallment" ADD CONSTRAINT "EmporioReceivedInvoiceInstallment_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "EmporioReceivedInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

