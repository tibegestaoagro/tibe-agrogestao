-- CreateEnum
CREATE TYPE "EmporioMachineType" AS ENUM ('trator', 'colheitadeira', 'plantadeira', 'pulverizador', 'implemento', 'outro');

-- CreateEnum
CREATE TYPE "EmporioMachineStage" AS ENUM ('em_reforma', 'disponivel');

-- CreateEnum
CREATE TYPE "EmporioMachineCostKind" AS ENUM ('peca_estoque', 'peca_comprada', 'servico', 'pneu', 'pintura', 'outro');

-- AlterEnum
ALTER TYPE "EmporioCostCenterSystemKey" ADD VALUE 'estoque_maquinas_usadas';

-- CreateTable
CREATE TABLE "EmporioUsedMachine" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "emporio_product_id" TEXT NOT NULL,
    "establishment_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "operation_key" TEXT NOT NULL,
    "machine_type" "EmporioMachineType" NOT NULL,
    "brand" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER,
    "serial" TEXT,
    "hour_meter" DECIMAL(12,1),
    "stage" "EmporioMachineStage" NOT NULL,
    "entry_date" DATE,
    "notes" TEXT,
    "archived_at" TIMESTAMP(3),
    "created_by_user_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioUsedMachine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioUsedMachineCost" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "machine_id" TEXT NOT NULL,
    "kind" "EmporioMachineCostKind" NOT NULL,
    "description" TEXT NOT NULL,
    "occurred_at" DATE NOT NULL,
    "operation_key" TEXT,
    "stock_movement_id" TEXT,
    "financial_entry_id" TEXT,
    "linked" BOOLEAN NOT NULL DEFAULT false,
    "previous_cost_center_id" TEXT,
    "canceled_at" TIMESTAMP(3),
    "canceled_by_user_id" TEXT,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioUsedMachineCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioUsedMachineAttachment" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "machine_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "pathname" TEXT NOT NULL,
    "uploaded_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "EmporioUsedMachineAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmporioUsedMachine_emporio_product_id_key" ON "EmporioUsedMachine"("emporio_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioUsedMachine_tenant_id_code_key" ON "EmporioUsedMachine"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioUsedMachine_tenant_id_operation_key_key" ON "EmporioUsedMachine"("tenant_id", "operation_key");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioUsedMachineCost_stock_movement_id_key" ON "EmporioUsedMachineCost"("stock_movement_id");

-- CreateIndex
CREATE INDEX "EmporioUsedMachineCost_machine_id_idx" ON "EmporioUsedMachineCost"("machine_id");

-- CreateIndex
CREATE INDEX "EmporioUsedMachineCost_financial_entry_id_idx" ON "EmporioUsedMachineCost"("financial_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioUsedMachineCost_tenant_id_operation_key_key" ON "EmporioUsedMachineCost"("tenant_id", "operation_key");

-- CreateIndex
CREATE INDEX "EmporioUsedMachineAttachment_machine_id_idx" ON "EmporioUsedMachineAttachment"("machine_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioUsedMachineAttachment_tenant_id_pathname_key" ON "EmporioUsedMachineAttachment"("tenant_id", "pathname");

-- AddForeignKey
ALTER TABLE "EmporioUsedMachine" ADD CONSTRAINT "EmporioUsedMachine_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachine" ADD CONSTRAINT "EmporioUsedMachine_emporio_product_id_fkey" FOREIGN KEY ("emporio_product_id") REFERENCES "EmporioProduct"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachine" ADD CONSTRAINT "EmporioUsedMachine_establishment_id_fkey" FOREIGN KEY ("establishment_id") REFERENCES "Establishment"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachineCost" ADD CONSTRAINT "EmporioUsedMachineCost_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachineCost" ADD CONSTRAINT "EmporioUsedMachineCost_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "EmporioUsedMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachineCost" ADD CONSTRAINT "EmporioUsedMachineCost_stock_movement_id_fkey" FOREIGN KEY ("stock_movement_id") REFERENCES "StockMovement"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachineCost" ADD CONSTRAINT "EmporioUsedMachineCost_financial_entry_id_fkey" FOREIGN KEY ("financial_entry_id") REFERENCES "FinancialEntry"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachineAttachment" ADD CONSTRAINT "EmporioUsedMachineAttachment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioUsedMachineAttachment" ADD CONSTRAINT "EmporioUsedMachineAttachment_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "EmporioUsedMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Uma origem por linha de custo: saída de estoque OU conta a pagar, nunca as duas, nunca nenhuma.
-- O Prisma não representa CHECK no schema.
ALTER TABLE "EmporioUsedMachineCost" ADD CONSTRAINT "EmporioUsedMachineCost_uma_origem"
  CHECK (("stock_movement_id" IS NULL) <> ("financial_entry_id" IS NULL));
