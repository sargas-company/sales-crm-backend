-- AlterTable
ALTER TABLE "Lead" ADD COLUMN "proposalId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Lead_proposalId_key" ON "Lead"("proposalId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
