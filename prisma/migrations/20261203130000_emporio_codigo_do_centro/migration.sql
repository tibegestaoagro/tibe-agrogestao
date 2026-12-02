-- Entrega 4c-1b (Q422, C62 e C63): o código de texto do centro de custo e a natureza tributária sobre resultado.

-- AlterEnum
ALTER TYPE "EmporioCostNature" ADD VALUE 'tributaria_resultado';

-- AlterTable
ALTER TABLE "EmporioCostCenter" ADD COLUMN     "code_label" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "EmporioCostCenter_tenant_id_code_label_key" ON "EmporioCostCenter"("tenant_id", "code_label");
