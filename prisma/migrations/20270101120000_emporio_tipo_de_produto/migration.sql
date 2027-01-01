-- CreateEnum
CREATE TYPE "EmporioProductKind" AS ENUM ('venda', 'materia_prima', 'uso_consumo');

-- AlterTable
ALTER TABLE "EmporioProduct" ADD COLUMN     "kind" "EmporioProductKind" NOT NULL DEFAULT 'venda';

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "received_invoice_item_id" TEXT;

-- CreateIndex
CREATE INDEX "StockMovement_received_invoice_item_id_idx" ON "StockMovement"("received_invoice_item_id");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_received_invoice_item_id_fkey" FOREIGN KEY ("received_invoice_item_id") REFERENCES "EmporioReceivedInvoiceItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Q710: o insumo de hoje passa a ser materia-prima; o resto fica em venda pelo default.
UPDATE "EmporioProduct" SET "kind" = 'materia_prima' WHERE "is_supply" = true;
