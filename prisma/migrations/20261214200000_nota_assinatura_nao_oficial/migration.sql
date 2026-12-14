-- AlterTable
ALTER TABLE "EmporioReceivedInvoice" ADD COLUMN     "signature_accepted_by_id" TEXT,
ADD COLUMN     "signature_issuer" TEXT,
ADD COLUMN     "signature_official" BOOLEAN NOT NULL DEFAULT true;

-- AddForeignKey
ALTER TABLE "EmporioReceivedInvoice" ADD CONSTRAINT "EmporioReceivedInvoice_signature_accepted_by_id_fkey" FOREIGN KEY ("signature_accepted_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
