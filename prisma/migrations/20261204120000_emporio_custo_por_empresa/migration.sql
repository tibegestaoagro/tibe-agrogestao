-- AlterTable
ALTER TABLE "EmporioSettings" ADD COLUMN     "cost_scope" TEXT NOT NULL DEFAULT 'loja';

-- Check que o schema.prisma não representa (defesa em profundidade: a action já recusa antes).
ALTER TABLE "EmporioSettings" ADD CONSTRAINT "EmporioSettings_cost_scope" CHECK ("cost_scope" IN ('loja', 'empresa'));
