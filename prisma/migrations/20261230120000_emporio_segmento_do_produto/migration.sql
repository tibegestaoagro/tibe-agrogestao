-- CreateTable
CREATE TABLE "EmporioSegment" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmporioSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmporioProductSegment" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "emporio_product_id" TEXT NOT NULL,
    "segment_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmporioProductSegment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmporioSegment_tenant_id_idx" ON "EmporioSegment"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioSegment_tenant_id_name_key_key" ON "EmporioSegment"("tenant_id", "name_key");

-- CreateIndex
CREATE INDEX "EmporioProductSegment_tenant_id_idx" ON "EmporioProductSegment"("tenant_id");

-- CreateIndex
CREATE INDEX "EmporioProductSegment_segment_id_idx" ON "EmporioProductSegment"("segment_id");

-- CreateIndex
CREATE UNIQUE INDEX "EmporioProductSegment_emporio_product_id_segment_id_key" ON "EmporioProductSegment"("emporio_product_id", "segment_id");

-- AddForeignKey
ALTER TABLE "EmporioSegment" ADD CONSTRAINT "EmporioSegment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioProductSegment" ADD CONSTRAINT "EmporioProductSegment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioProductSegment" ADD CONSTRAINT "EmporioProductSegment_emporio_product_id_fkey" FOREIGN KEY ("emporio_product_id") REFERENCES "EmporioProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmporioProductSegment" ADD CONSTRAINT "EmporioProductSegment_segment_id_fkey" FOREIGN KEY ("segment_id") REFERENCES "EmporioSegment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

