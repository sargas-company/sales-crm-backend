-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_proposalId_fkey";

-- DropIndex
DROP INDEX "Lead_proposalId_key";

-- AlterTable
ALTER TABLE "Lead" DROP COLUMN "proposalId";
