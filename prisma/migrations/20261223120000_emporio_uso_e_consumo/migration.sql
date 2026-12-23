-- Ajustes de 23/12 (Q542, Q543): só aditiva.
-- O valor novo do enum não é usado dentro desta migração (o Postgres não deixa usá-lo na mesma transação).
ALTER TYPE "EmporioInvoiceItemDestination" ADD VALUE 'materia_prima';

CREATE TYPE "EmporioConsumptionClass" AS ENUM ('tributado', 'st', 'nao_se_aplica');

ALTER TABLE "EmporioReceivedInvoiceItem" ADD COLUMN "consumption_class" "EmporioConsumptionClass";

ALTER TABLE "EmporioSupplierItemLink" ADD COLUMN "consumption_class" "EmporioConsumptionClass";
