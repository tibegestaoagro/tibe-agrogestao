-- AlterTable
ALTER TABLE "EmporioSale" ADD COLUMN     "franchisee_credit_charged" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Establishment" ADD COLUMN     "state_registration" TEXT;

-- Q505: as vendas feitas na regra da Q490 (a partir de 14/12 21h UTC) o cliente pagou so os itens.
UPDATE "EmporioSale" SET "franchisee_credit_charged" = false
WHERE "franchisee_credit" > 0 AND "created_at" >= '2026-12-14 21:00:00+00';
