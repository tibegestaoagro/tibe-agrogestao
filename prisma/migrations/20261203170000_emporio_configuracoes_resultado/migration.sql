-- CreateEnum
CREATE TYPE "EmporioTaxRegimeKind" AS ENUM ('nao_informado', 'simples_nacional', 'lucro_presumido', 'lucro_real');

-- AlterTable
ALTER TABLE "EmporioSettings" ADD COLUMN     "abc_limit_a" INTEGER NOT NULL DEFAULT 80,
ADD COLUMN     "abc_limit_b" INTEGER NOT NULL DEFAULT 95,
ADD COLUMN     "commercial_weekdays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[];

-- CreateTable
CREATE TABLE "EmporioTaxRegime" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "regime" "EmporioTaxRegimeKind" NOT NULL,
    "sales_deduction_pct" DECIMAL(5,2),
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioTaxRegime_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioHoliday" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "establishment_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioHoliday_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioHarvest" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioHarvest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioTaxRegime_tenant_id_idx" ON "EmporioTaxRegime"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioTaxRegime_company_id_valid_from_key" ON "EmporioTaxRegime"("company_id", "valid_from");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioHoliday_tenant_id_date_establishment_id_key" ON "EmporioHoliday"("tenant_id", "date", "establishment_id");

-- CreateIndex
CREATE INDEX "EmporioHarvest_tenant_id_idx" ON "EmporioHarvest"("tenant_id");

-- AddForeignKey
ALTER TABLE "EmporioTaxRegime" ADD CONSTRAINT "EmporioTaxRegime_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioTaxRegime" ADD CONSTRAINT "EmporioTaxRegime_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioTaxRegime" ADD CONSTRAINT "EmporioTaxRegime_updated_by_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioHoliday" ADD CONSTRAINT "EmporioHoliday_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioHoliday" ADD CONSTRAINT "EmporioHoliday_establishment_id_fkey" FOREIGN KEY ("establishment_id") REFERENCES "Establishment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioHarvest" ADD CONSTRAINT "EmporioHarvest_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Checks que o schema.prisma não representa (defesa em profundidade: a action já recusa antes).
ALTER TABLE "EmporioSettings" ADD CONSTRAINT "EmporioSettings_abc_limites" CHECK ("abc_limit_a" > 0 AND "abc_limit_a" < "abc_limit_b" AND "abc_limit_b" < 100);
ALTER TABLE "EmporioTaxRegime" ADD CONSTRAINT "EmporioTaxRegime_pct" CHECK ("sales_deduction_pct" IS NULL OR ("sales_deduction_pct" >= 0 AND "sales_deduction_pct" <= 100));
ALTER TABLE "EmporioHarvest" ADD CONSTRAINT "EmporioHarvest_datas" CHECK ("ends_on" >= "starts_on");
