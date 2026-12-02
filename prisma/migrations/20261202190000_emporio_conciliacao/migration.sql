-- CreateEnum
CREATE TYPE "EmporioStatementLineStatus" AS ENUM ('aberta', 'casada', 'ignorada');

-- CreateEnum
CREATE TYPE "EmporioOfxFormat" AS ENUM ('ofx1', 'ofx2');

-- CreateEnum
CREATE TYPE "EmporioReconcileSource" AS ENUM ('manual', 'ofx');

-- AlterTable
ALTER TABLE "BankAccount" ADD COLUMN     "ofx_account_ref" TEXT;

-- AlterTable
ALTER TABLE "CardReceivable" ADD COLUMN     "reconciled_source" "EmporioReconcileSource";

-- AlterTable
ALTER TABLE "CashMovement" ADD COLUMN     "reconciled_source" "EmporioReconcileSource";

-- CreateTable
CREATE TABLE "EmporioBankStatementImport" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "bank_account_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "format" "EmporioOfxFormat" NOT NULL,
    "period_start" DATE,
    "period_end" DATE,
    "bank_balance" DECIMAL(14,2),
    "bank_balance_on" DATE,
    "new_lines" INTEGER NOT NULL,
    "repeated_lines" INTEGER NOT NULL,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioBankStatementImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioBankStatementLine" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "import_id" TEXT NOT NULL,
    "bank_account_id" TEXT NOT NULL,
    "fitid" TEXT NOT NULL,
    "posted_on" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "trn_type" TEXT,
    "description" TEXT,
    "status" "EmporioStatementLineStatus" NOT NULL DEFAULT 'aberta',
    "cash_movement_id" TEXT,
    "card_receivable_id" TEXT,
    "matched_by_user_id" TEXT,
    "matched_at" TIMESTAMP(3),
    "ignored_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioBankStatementLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioBankBalanceCheck" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "bank_account_id" TEXT NOT NULL,
    "balance_on" DATE NOT NULL,
    "bank_balance" DECIMAL(14,2) NOT NULL,
    "source" "EmporioReconcileSource" NOT NULL,
    "notes" TEXT,
    "import_id" TEXT,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioBankBalanceCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioBankStatementImport_tenant_id_bank_account_id_sha256_idx" ON "EmporioBankStatementImport"("tenant_id", "bank_account_id", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioBankStatementImport_bank_account_id_sha256_key" ON "EmporioBankStatementImport"("bank_account_id", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioBankStatementLine_cash_movement_id_key" ON "EmporioBankStatementLine"("cash_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioBankStatementLine_card_receivable_id_key" ON "EmporioBankStatementLine"("card_receivable_id");

-- CreateIndex
CREATE INDEX "EmporioBankStatementLine_tenant_id_bank_account_id_status_idx" ON "EmporioBankStatementLine"("tenant_id", "bank_account_id", "status");

-- CreateIndex
CREATE INDEX "EmporioBankStatementLine_import_id_idx" ON "EmporioBankStatementLine"("import_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioBankStatementLine_bank_account_id_fitid_key" ON "EmporioBankStatementLine"("bank_account_id", "fitid");

-- CreateIndex
CREATE INDEX "EmporioBankBalanceCheck_tenant_id_bank_account_id_balance_o_idx" ON "EmporioBankBalanceCheck"("tenant_id", "bank_account_id", "balance_on");

-- AddForeignKey
ALTER TABLE "EmporioBankStatementImport" ADD CONSTRAINT "EmporioBankStatementImport_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankStatementImport" ADD CONSTRAINT "EmporioBankStatementImport_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankStatementLine" ADD CONSTRAINT "EmporioBankStatementLine_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankStatementLine" ADD CONSTRAINT "EmporioBankStatementLine_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "EmporioBankStatementImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankStatementLine" ADD CONSTRAINT "EmporioBankStatementLine_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankStatementLine" ADD CONSTRAINT "EmporioBankStatementLine_cash_movement_id_fkey" FOREIGN KEY ("cash_movement_id") REFERENCES "CashMovement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankStatementLine" ADD CONSTRAINT "EmporioBankStatementLine_card_receivable_id_fkey" FOREIGN KEY ("card_receivable_id") REFERENCES "CardReceivable"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankBalanceCheck" ADD CONSTRAINT "EmporioBankBalanceCheck_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankBalanceCheck" ADD CONSTRAINT "EmporioBankBalanceCheck_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioBankBalanceCheck" ADD CONSTRAINT "EmporioBankBalanceCheck_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "EmporioBankStatementImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- CHECK escrito a mao (o Prisma nao representa): casada tem exatamente um par; as outras nenhum.
ALTER TABLE "EmporioBankStatementLine" ADD CONSTRAINT "EmporioBankStatementLine_pair_matches_status" CHECK (
  (status = 'casada' AND ((cash_movement_id IS NOT NULL)::int + (card_receivable_id IS NOT NULL)::int) = 1)
  OR (status <> 'casada' AND cash_movement_id IS NULL AND card_receivable_id IS NULL)
);
