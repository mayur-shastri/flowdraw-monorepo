ALTER TABLE "Diagram"
    ADD COLUMN "savedGeneration" TEXT,
    ADD COLUMN "savedRevision" INTEGER,
    ADD COLUMN "savedToken" TEXT,
    ADD COLUMN "savedAt" TIMESTAMP(3),
    ADD COLUMN "savedBy" TEXT;
