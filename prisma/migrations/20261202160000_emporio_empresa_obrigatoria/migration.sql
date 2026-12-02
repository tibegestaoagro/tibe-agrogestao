-- Documento Mestre, Entrega 1b: a empresa passa a ser obrigatória na loja e na conta bancária.
-- A Entrega 1 criou `company_id` anulável e preencheu todas as linhas (conferido em produção:
-- nenhuma loja nem conta sem empresa). Sem backfill aqui de propósito: um nulo seria problema real.
-- O `onDelete` passa de SetNull para NoAction (SetNull é impossível com coluna NOT NULL). Apagar uma
-- empresa com loja ou conta continua recusado, mas a checagem vai para o fim do comando: Restrict seria
-- checado linha a linha e apagar o Tenant (cascata) dependeria da ordem em que as chaves disparam.

-- DropForeignKey
ALTER TABLE "BankAccount" DROP CONSTRAINT "BankAccount_company_id_fkey";

-- DropForeignKey
ALTER TABLE "Establishment" DROP CONSTRAINT "Establishment_company_id_fkey";

-- AlterTable
ALTER TABLE "BankAccount" ALTER COLUMN "company_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "Establishment" ALTER COLUMN "company_id" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "Establishment" ADD CONSTRAINT "Establishment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "EmporioCompany"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
