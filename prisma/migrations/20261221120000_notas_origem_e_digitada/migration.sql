-- CreateEnum
CREATE TYPE "EmporioReceivedInvoiceOrigin" AS ENUM ('xml_assinado', 'xml_sem_assinatura', 'digitada');

-- CreateEnum
CREATE TYPE "EmporioFreightPayer" AS ENUM ('emitente', 'destinatario', 'terceiros', 'proprio_emitente', 'proprio_destinatario', 'sem_frete');

-- AlterTable
ALTER TABLE "EmporioReceivedInvoice" ADD COLUMN     "additional_info" TEXT,
ADD COLUMN     "carrier_document" TEXT,
ADD COLUMN     "carrier_name" TEXT,
ADD COLUMN     "freight_payer" "EmporioFreightPayer",
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "operation_nature" TEXT,
ADD COLUMN     "origin" "EmporioReceivedInvoiceOrigin" NOT NULL DEFAULT 'xml_assinado',
ALTER COLUMN "protocol" DROP NOT NULL,
ALTER COLUMN "file_name" DROP NOT NULL,
ALTER COLUMN "sha256" DROP NOT NULL,
ALTER COLUMN "xml" DROP NOT NULL;
