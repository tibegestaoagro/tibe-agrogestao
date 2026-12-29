-- CreateTable
CREATE TABLE "EmporioProductStore" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "emporio_product_id" TEXT NOT NULL,
    "establishment_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioProductStore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioProductStore_tenant_id_idx" ON "EmporioProductStore"("tenant_id");

-- CreateIndex
CREATE INDEX "EmporioProductStore_establishment_id_idx" ON "EmporioProductStore"("establishment_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioProductStore_emporio_product_id_establishment_id_key" ON "EmporioProductStore"("emporio_product_id", "establishment_id");

-- AddForeignKey
ALTER TABLE "EmporioProductStore" ADD CONSTRAINT "EmporioProductStore_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioProductStore" ADD CONSTRAINT "EmporioProductStore_emporio_product_id_fkey" FOREIGN KEY ("emporio_product_id") REFERENCES "EmporioProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioProductStore" ADD CONSTRAINT "EmporioProductStore_establishment_id_fkey" FOREIGN KEY ("establishment_id") REFERENCES "Establishment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

