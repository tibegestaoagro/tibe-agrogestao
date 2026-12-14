-- AlterTable
ALTER TABLE "EmporioProduct" ADD COLUMN     "is_supply" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ProductPresentation" ADD COLUMN     "purchase_only" BOOLEAN NOT NULL DEFAULT false;
