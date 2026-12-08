-- AlterTable
ALTER TABLE "FinancialEntry" ADD COLUMN     "emporio_archived_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "FinancialEntry_tenant_id_emporio_archived_at_idx" ON "FinancialEntry"("tenant_id", "emporio_archived_at");

-- Onda 3 (C167): as contas que a pessoa cancelou antes deste campo existir
-- (as duas actions de cancelar gravam a nota "Cancelada: <motivo>") passam a
-- constar como arquivadas. Cancelamento posto pelo sistema nao tem essa nota.
UPDATE "FinancialEntry"
SET "emporio_archived_at" = COALESCE("updated_at", "created_at")
WHERE "status" = 'cancelled' AND "related_module" = 'emporio' AND "notes" LIKE '%Cancelada: %';
