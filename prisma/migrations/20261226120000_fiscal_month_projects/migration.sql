-- CreateTable
CREATE TABLE "FiscalMonthProject" (
    "id" TEXT NOT NULL,
    "fiscalMonthId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalMonthProject_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FiscalMonthProject_projectId_idx" ON "FiscalMonthProject"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "FiscalMonthProject_fiscalMonthId_projectId_key" ON "FiscalMonthProject"("fiscalMonthId", "projectId");

-- AddForeignKey
ALTER TABLE "FiscalMonthProject" ADD CONSTRAINT "FiscalMonthProject_fiscalMonthId_fkey" FOREIGN KEY ("fiscalMonthId") REFERENCES "FiscalMonth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FiscalMonthProject" ADD CONSTRAINT "FiscalMonthProject_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: a month keeps every project that already has at least one entry in it.
INSERT INTO "FiscalMonthProject" ("id", "fiscalMonthId", "projectId", "updatedAt")
SELECT gen_random_uuid()::text, pairs."fiscalMonthId", pairs."projectId", CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT fw."fiscalMonthId", we."projectId"
    FROM "WeeklyEntry" we
    JOIN "FiscalWeek" fw ON fw."id" = we."fiscalWeekId"
) pairs;
