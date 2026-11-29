-- Upwork daily position tracking. Two independent new tables:
--   UpworkClientProfile — Upwork-side client accounts
--                         (firstName + optional lastName + optional
--                         country).
--   UpworkPosition      — one row per (date, dev, client, keyword).
-- Position.keywordId FKs the existing UpworkKeyword catalogue so
-- weekly snapshots (UpworkMetricsSnapshot / UpworkMetricsSnapshotPosition)
-- and daily positions share the same per-dev phrase vocabulary.
-- Service-level check: keyword.profileId must equal
-- Position.developerProfileId.

CREATE TABLE "UpworkClientProfile" (
  "id"        TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName"  TEXT,
  "country"   TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UpworkClientProfile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UpworkClientProfile_firstName_idx"
  ON "UpworkClientProfile"("firstName");

CREATE INDEX "UpworkClientProfile_country_idx"
  ON "UpworkClientProfile"("country");

CREATE TABLE "UpworkPosition" (
  "id"                 TEXT NOT NULL,
  "date"               TIMESTAMP(3) NOT NULL,
  "developerProfileId" TEXT NOT NULL,
  "clientProfileId"    TEXT NOT NULL,
  "keywordId"          TEXT NOT NULL,
  "position"           INTEGER NOT NULL,
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UpworkPosition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UpworkPosition_date_developerProfileId_clientProfileId_keywordId_key"
  ON "UpworkPosition"("date", "developerProfileId", "clientProfileId", "keywordId");

CREATE INDEX "UpworkPosition_date_idx"
  ON "UpworkPosition"("date");

CREATE INDEX "UpworkPosition_developerProfileId_date_idx"
  ON "UpworkPosition"("developerProfileId", "date");

CREATE INDEX "UpworkPosition_clientProfileId_date_idx"
  ON "UpworkPosition"("clientProfileId", "date");

CREATE INDEX "UpworkPosition_keywordId_idx"
  ON "UpworkPosition"("keywordId");

ALTER TABLE "UpworkPosition"
  ADD CONSTRAINT "UpworkPosition_developerProfileId_fkey"
  FOREIGN KEY ("developerProfileId") REFERENCES "UpworkProfile"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UpworkPosition"
  ADD CONSTRAINT "UpworkPosition_clientProfileId_fkey"
  FOREIGN KEY ("clientProfileId") REFERENCES "UpworkClientProfile"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "UpworkPosition"
  ADD CONSTRAINT "UpworkPosition_keywordId_fkey"
  FOREIGN KEY ("keywordId") REFERENCES "UpworkKeyword"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
