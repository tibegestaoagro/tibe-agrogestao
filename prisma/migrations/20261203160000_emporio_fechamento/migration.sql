-- CreateEnum
CREATE TYPE "EmporioPeriodKind" AS ENUM ('financeiro', 'economico');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emporio_close_denied" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "EmporioPeriodClose" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "kind" "EmporioPeriodKind" NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL,
    "closed_by_user_id" TEXT,
    "reopened_at" TIMESTAMP(3),
    "reopened_by_user_id" TEXT,
    "reopen_reason" TEXT,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioPeriodClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioPeriodClose_tenant_id_company_id_month_kind_idx" ON "EmporioPeriodClose"("tenant_id", "company_id", "month", "kind");

-- AddForeignKey
ALTER TABLE "EmporioPeriodClose" ADD CONSTRAINT "EmporioPeriodClose_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPeriodClose" ADD CONSTRAINT "EmporioPeriodClose_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPeriodClose" ADD CONSTRAINT "EmporioPeriodClose_closed_by_user_id_fkey" FOREIGN KEY ("closed_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioPeriodClose" ADD CONSTRAINT "EmporioPeriodClose_reopened_by_user_id_fkey" FOREIGN KEY ("reopened_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Entrega 6a (C104): CHECK que o schema.prisma não representa. O mês vem no
-- formato AAAA-MM (mês 01 a 12). Nenhuma linha é criada.
ALTER TABLE "EmporioPeriodClose" ADD CONSTRAINT "EmporioPeriodClose_mes" CHECK (
  "month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
);
