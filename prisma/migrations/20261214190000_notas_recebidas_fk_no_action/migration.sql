-- DropForeignKey
ALTER TABLE "EmporioReceivedInvoice" DROP CONSTRAINT "EmporioReceivedInvoice_company_id_fkey";

-- DropForeignKey
ALTER TABLE "EmporioReceivedInvoice" DROP CONSTRAINT "EmporioReceivedInvoice_supplier_id_fkey";

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "EmporioSupplier"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
