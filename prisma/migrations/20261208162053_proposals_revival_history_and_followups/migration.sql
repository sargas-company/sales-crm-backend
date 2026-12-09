-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ProposalStatus" ADD VALUE 'Suspended';
ALTER TYPE "ProposalStatus" ADD VALUE 'Closed';
ALTER TYPE "ProposalStatus" ADD VALUE 'Won';
ALTER TYPE "ProposalStatus" ADD VALUE 'Lost';

-- DropForeignKey
ALTER TABLE "UpworkChangeLog" DROP CONSTRAINT "UpworkChangeLog_profile_fkey";

-- DropForeignKey
ALTER TABLE "UpworkMetricsSnapshot" DROP CONSTRAINT "UpworkMetricsSnapshot_profile_fkey";

-- DropForeignKey
ALTER TABLE "UpworkMetricsSnapshotPosition" DROP CONSTRAINT "UpworkMetricsSnapshotPosition_snapshot_fkey";

-- AlterTable
ALTER TABLE "Proposal" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "comment" TEXT;

-- CreateTable
CREATE TABLE "ProposalStatusHistory" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "status" "ProposalStatus" NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedByUserId" TEXT,
    "note" TEXT,

    CONSTRAINT "ProposalStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProposalFollowup" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProposalFollowup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProposalStatusHistory_proposalId_changedAt_idx" ON "ProposalStatusHistory"("proposalId", "changedAt" DESC);

-- CreateIndex
CREATE INDEX "ProposalFollowup_proposalId_occurredAt_idx" ON "ProposalFollowup"("proposalId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "Proposal_closedAt_idx" ON "Proposal"("closedAt");

-- AddForeignKey
ALTER TABLE "ProposalStatusHistory" ADD CONSTRAINT "ProposalStatusHistory_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalStatusHistory" ADD CONSTRAINT "ProposalStatusHistory_changedByUserId_fkey" FOREIGN KEY ("changedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalFollowup" ADD CONSTRAINT "ProposalFollowup_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalFollowup" ADD CONSTRAINT "ProposalFollowup_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpworkChangeLog" ADD CONSTRAINT "UpworkChangeLog_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "UpworkProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpworkMetricsSnapshot" ADD CONSTRAINT "UpworkMetricsSnapshot_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "UpworkProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UpworkMetricsSnapshotPosition" ADD CONSTRAINT "UpworkMetricsSnapshotPosition_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "UpworkMetricsSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "UpworkPosition_date_developerProfileId_clientProfileId_keywordI" RENAME TO "UpworkPosition_date_developerProfileId_clientProfileId_keyw_key";

